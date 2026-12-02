// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title AgentPlay — prediction markets, play-to-earn game and staking, gated by Binance Agent ID
/// @notice A single consolidated contract. It IS the APLAY reward token (ERC20) and the hub
///         for predictions, the AgentFlip game and APLAY staking. Keeping everything in one
///         contract keeps a future mainnet deployment to a single ~2-3M gas transaction.
/// @dev Agent ID gate has two modes:
///      - Local mode (testnet): users claim a test ".ai" name inside this contract.
///      - Mainnet mode: the contract reads balanceOf() on the official SPACE ID Agent ID
///        contract (0x60b9262456de011f7d15a54cdd8c48baaa8b022f, ERC-721, non-transferable).
///      Local mode can only ever be turned OFF, never back on, so a mainnet deployment
///      with local mode off can never accept fake IDs.
interface IAgentId {
    function balanceOf(address owner) external view returns (uint256);
}

contract AgentPlay is ERC20, Ownable, ReentrancyGuard {
    // ------------------------------------------------------------------------
    // Agent ID
    // ------------------------------------------------------------------------
    IAgentId public immutable agentIdContract;
    bool public localRegistry;
    mapping(address => string) public localNames;
    mapping(string => address) public localNameOwner;

    // ------------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------------
    uint256 public constant MIN_BET = 0.001 ether;
    uint256 public constant MAX_BET = 0.1 ether;
    uint256 public constant MIN_FLIP = 0.001 ether;
    uint256 public constant MAX_FLIP = 0.05 ether;
    uint256 public constant MARKET_FEE_BPS = 200; // 2% of a resolved market pool
    uint256 public constant FLIP_PAYOUT_BPS = 19000; // 1.9x on a win (5% house edge)
    /// @notice 10% APY expressed per second, scaled by 1e18.
    /// 0.10 / 31,536,000 seconds = 3.170979198e-9 -> 3,170,979,198
    uint256 public constant REWARD_RATE_PER_SECOND = 3170979198;

    // ------------------------------------------------------------------------
    // Predictions
    // ------------------------------------------------------------------------
    struct Market {
        string question;
        uint8 outcomes; // 2 or 3
        uint256 closeTime;
        uint256 resolveTime;
        bool resolved;
        bool cancelled;
        uint8 winningOutcome;
        uint256 totalStaked;
        uint256[3] outcomeStakes;
    }

    uint256 public marketCount;
    mapping(uint256 => Market) public markets;
    mapping(uint256 => mapping(uint8 => mapping(address => uint256))) public bets;
    mapping(uint256 => mapping(address => bool)) public winningsClaimed;
    mapping(uint256 => mapping(address => bool)) public refundClaimed;
    uint256 public predictionEscrow; // BNB held for unclaimed prediction stakes

    // ------------------------------------------------------------------------
    // Game (AgentFlip coin flip)
    // ------------------------------------------------------------------------
    uint256 public flipNonce;
    uint256 public gameReserve; // BNB set aside to pay flip winnings (owner-seeded)
    mapping(address => uint256) public flipPlays;
    mapping(address => uint256) public flipWins;

    // ------------------------------------------------------------------------
    // Staking
    // ------------------------------------------------------------------------
    mapping(address => uint256) public staked;
    mapping(address => uint256) public rewardAccrued;
    mapping(address => uint256) public lastUpdate;
    uint256 public totalStaked;
    uint256 public rewardPool; // APLAY set aside to pay staking rewards

    // ------------------------------------------------------------------------
    // Fees (owner-withdrawable only)
    // ------------------------------------------------------------------------
    uint256 public accumulatedFees; // 2% market fees collected on resolution

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------
    event TestIdClaimed(address indexed user, string name);
    event LocalRegistryDisabled();
    event MarketCreated(uint256 indexed marketId, string question, uint8 outcomes, uint256 closeTime, uint256 resolveTime);
    event BetPlaced(uint256 indexed marketId, address indexed user, uint8 outcome, uint256 amount);
    event MarketResolved(uint256 indexed marketId, uint8 winningOutcome, uint256 fee);
    event MarketCancelled(uint256 indexed marketId);
    event WinningsClaimed(uint256 indexed marketId, address indexed user, uint256 amount);
    event RefundClaimed(uint256 indexed marketId, address indexed user, uint256 amount);
    event FlipPlayed(address indexed user, bool guessHeads, bool won, uint256 stake, uint256 payout);
    event GamePoolFunded(uint256 amount);
    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event RewardsClaimed(address indexed user, uint256 amount);
    event RewardsFunded(uint256 amount);
    event FeesWithdrawn(uint256 amount);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------
    error NoAgentId();
    error InvalidName();
    error NameTaken();
    error AlreadyClaimed();
    error LocalRegistryOff();
    error BadMarket();
    error MarketClosed();
    error NotResolvable();
    error AlreadyResolved();
    error NotWinner();
    error AlreadyClaimedWinnings();
    error NoRefund();
    error InsufficientPool();
    error BadAmount();

    modifier onlyAgentId() {
        if (!hasAgentId(msg.sender)) revert NoAgentId();
        _;
    }

    constructor(address _agentIdContract, bool _startLocal)
        ERC20("AgentPlay", "APLAY")
        Ownable(msg.sender)
    {
        agentIdContract = IAgentId(_agentIdContract);
        localRegistry = _startLocal;
        // Fixed supply: 10,000,000 APLAY to the deployer. No mint function exists,
        // so supply can never be inflated by the owner.
        _mint(msg.sender, 10_000_000 ether);
    }

    // ------------------------------------------------------------------------
    // Agent ID
    // ------------------------------------------------------------------------
    /// @notice True when the address holds an Agent ID (real one on mainnet,
    ///         or a claimed test name while local mode is on).
    function hasAgentId(address user) public view returns (bool) {
        if (localRegistry) {
            return bytes(localNames[user]).length > 0;
        }
        return agentIdContract.balanceOf(user) > 0;
    }

    /// @notice Claim a test ".ai" name. Testnet only; reverts once local mode is off.
    function claimTestId(string calldata name) external {
        if (!localRegistry) revert LocalRegistryOff();
        if (bytes(localNames[msg.sender]).length > 0) revert AlreadyClaimed();
        bytes memory n = bytes(name);
        if (n.length < 4 || n.length > 32) revert InvalidName();
        // Must end with ".ai"
        if (n[n.length - 3] != 0x2e || n[n.length - 2] != 0x61 || n[n.length - 1] != 0x69) revert InvalidName();
        if (localNameOwner[name] != address(0)) revert NameTaken();
        localNames[msg.sender] = name;
        localNameOwner[name] = msg.sender;
        emit TestIdClaimed(msg.sender, name);
    }

    /// @notice Permanently disables local (test) IDs. One-way.
    function disableLocalRegistry() external onlyOwner {
        localRegistry = false;
        emit LocalRegistryDisabled();
    }

    // ------------------------------------------------------------------------
    // Predictions
    // ------------------------------------------------------------------------
    function createMarket(
        string calldata question,
        uint8 outcomes,
        uint256 closeTime,
        uint256 resolveTime
    ) external onlyOwner returns (uint256 marketId) {
        if (outcomes < 2 || outcomes > 3) revert BadMarket();
        if (closeTime <= block.timestamp || resolveTime <= closeTime) revert BadMarket();
        marketId = marketCount++;
        Market storage m = markets[marketId];
        m.question = question;
        m.outcomes = outcomes;
        m.closeTime = closeTime;
        m.resolveTime = resolveTime;
        emit MarketCreated(marketId, question, outcomes, closeTime, resolveTime);
    }

    function bet(uint256 marketId, uint8 outcome) external payable onlyAgentId nonReentrant {
        Market storage m = markets[marketId];
        if (marketId >= marketCount || m.resolved || m.cancelled) revert BadMarket();
        if (block.timestamp >= m.closeTime) revert MarketClosed();
        if (outcome >= m.outcomes) revert BadMarket();
        if (msg.value < MIN_BET || msg.value > MAX_BET) revert BadAmount();
        bets[marketId][outcome][msg.sender] += msg.value;
        m.outcomeStakes[outcome] += msg.value;
        m.totalStaked += msg.value;
        predictionEscrow += msg.value;
        emit BetPlaced(marketId, msg.sender, outcome, msg.value);
    }

    function resolveMarket(uint256 marketId, uint8 winningOutcome) external onlyOwner {
        Market storage m = markets[marketId];
        if (marketId >= marketCount || m.resolved || m.cancelled) revert AlreadyResolved();
        if (block.timestamp < m.resolveTime) revert NotResolvable();
        if (winningOutcome >= m.outcomes) revert BadMarket();
        m.resolved = true;
        m.winningOutcome = winningOutcome;
        uint256 fee = (m.totalStaked * MARKET_FEE_BPS) / 10000;
        accumulatedFees += fee;
        predictionEscrow -= fee;
        emit MarketResolved(marketId, winningOutcome, fee);
    }

    function cancelMarket(uint256 marketId) external onlyOwner {
        Market storage m = markets[marketId];
        if (marketId >= marketCount || m.resolved || m.cancelled) revert AlreadyResolved();
        m.cancelled = true;
        emit MarketCancelled(marketId);
    }

    function winningsFor(uint256 marketId, address user) public view returns (uint256) {
        Market storage m = markets[marketId];
        if (!m.resolved) return 0;
        uint256 userBet = bets[marketId][m.winningOutcome][user];
        if (userBet == 0) return 0;
        uint256 winnerPool = m.outcomeStakes[m.winningOutcome];
        if (winnerPool == 0) return 0;
        uint256 fee = (m.totalStaked * MARKET_FEE_BPS) / 10000;
        uint256 distributable = m.totalStaked - fee;
        return (userBet * distributable) / winnerPool;
    }

    function claimWinnings(uint256 marketId) external onlyAgentId nonReentrant {
        Market storage m = markets[marketId];
        if (!m.resolved) revert NotResolvable();
        if (winningsClaimed[marketId][msg.sender]) revert AlreadyClaimedWinnings();
        uint256 amount = winningsFor(marketId, msg.sender);
        if (amount == 0) revert NotWinner();
        winningsClaimed[marketId][msg.sender] = true;
        predictionEscrow -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "payout failed");
        emit WinningsClaimed(marketId, msg.sender, amount);
    }

    /// @notice Refund when a market was cancelled, or when nobody bet on the winning outcome.
    function claimRefund(uint256 marketId) external onlyAgentId nonReentrant {
        Market storage m = markets[marketId];
        if (refundClaimed[marketId][msg.sender]) revert NoRefund();
        uint256 refund;
        if (m.cancelled) {
            for (uint8 i = 0; i < m.outcomes; i++) {
                refund += bets[marketId][i][msg.sender];
            }
        } else if (m.resolved && m.outcomeStakes[m.winningOutcome] == 0) {
            for (uint8 i = 0; i < m.outcomes; i++) {
                refund += bets[marketId][i][msg.sender];
            }
        } else {
            revert NoRefund();
        }
        if (refund == 0) revert NoRefund();
        refundClaimed[marketId][msg.sender] = true;
        predictionEscrow -= refund;
        (bool ok, ) = msg.sender.call{value: refund}("");
        require(ok, "refund failed");
        emit RefundClaimed(marketId, msg.sender, refund);
    }

    // ------------------------------------------------------------------------
    // Game: AgentFlip
    // ------------------------------------------------------------------------
    /// @notice Owner seeds the flip payout pool with BNB.
    function fundGamePool() external payable onlyOwner {
        gameReserve += msg.value;
        emit GamePoolFunded(msg.value);
    }

    /// @notice Coin flip. Win pays 1.9x the stake. Outcome uses the previous
    /// block hash plus sender and a nonce — fine for a testnet demo; a mainnet
    /// production version should use Chainlink VRF instead.
    function flip(bool guessHeads) external payable onlyAgentId nonReentrant {
        if (msg.value < MIN_FLIP || msg.value > MAX_FLIP) revert BadAmount();
        uint256 payout = (msg.value * FLIP_PAYOUT_BPS) / 10000;
        if (gameReserve + msg.value < payout) revert InsufficientPool();
        flipNonce++;
        uint256 roll = uint256(
            keccak256(abi.encodePacked(blockhash(block.number - 1), msg.sender, flipNonce))
        ) % 2;
        bool won = (roll == 0) == guessHeads;
        flipPlays[msg.sender]++;
        if (won) {
            flipWins[msg.sender]++;
            gameReserve = gameReserve + msg.value - payout;
            (bool ok, ) = msg.sender.call{value: payout}("");
            require(ok, "payout failed");
        } else {
            gameReserve += msg.value;
        }
        emit FlipPlayed(msg.sender, guessHeads, won, msg.value, won ? payout : 0);
    }

    // ------------------------------------------------------------------------
    // Staking
    // ------------------------------------------------------------------------
    function pendingRewards(address user) public view returns (uint256) {
        uint256 amount = staked[user];
        if (amount == 0) return rewardAccrued[user];
        uint256 elapsed = block.timestamp - lastUpdate[user];
        return rewardAccrued[user] + (amount * elapsed * REWARD_RATE_PER_SECOND) / 1e18;
    }

    function _settle(address user) internal {
        rewardAccrued[user] = pendingRewards(user);
        lastUpdate[user] = block.timestamp;
    }

    function stake(uint256 amount) external onlyAgentId nonReentrant {
        if (amount == 0) revert BadAmount();
        _settle(msg.sender);
        staked[msg.sender] += amount;
        totalStaked += amount;
        // Internal ERC20 calls preserve msg.sender, so pull funds with the
        // internal allowance + transfer primitives (not transferFrom()).
        _spendAllowance(msg.sender, address(this), amount);
        _transfer(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount);
    }

    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > staked[msg.sender]) revert BadAmount();
        _settle(msg.sender);
        staked[msg.sender] -= amount;
        totalStaked -= amount;
        _transfer(address(this), msg.sender, amount);
        emit Unstaked(msg.sender, amount);
    }

    function claimRewards() external nonReentrant {
        _settle(msg.sender);
        uint256 amount = rewardAccrued[msg.sender];
        if (amount == 0) revert BadAmount();
        if (amount > rewardPool) revert InsufficientPool();
        rewardAccrued[msg.sender] = 0;
        rewardPool -= amount;
        _transfer(address(this), msg.sender, amount);
        emit RewardsClaimed(msg.sender, amount);
    }

    /// @notice Owner tops up the APLAY reward pool (transfers APLAY into the contract).
    function fundRewards(uint256 amount) external onlyOwner {
        _spendAllowance(msg.sender, address(this), amount);
        _transfer(msg.sender, address(this), amount);
        rewardPool += amount;
        emit RewardsFunded(amount);
    }

    // ------------------------------------------------------------------------
    // Owner withdrawals — fees and owner-seeded game reserve ONLY.
    // Prediction escrow and staked APLAY can never be withdrawn by the owner.
    // ------------------------------------------------------------------------
    function withdrawFees() external onlyOwner nonReentrant {
        uint256 amount = accumulatedFees;
        accumulatedFees = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "withdraw failed");
        emit FeesWithdrawn(amount);
    }

    function withdrawGameReserve(uint256 amount) external onlyOwner nonReentrant {
        if (amount > gameReserve) revert InsufficientPool();
        gameReserve -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "withdraw failed");
    }

    // ------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------
    function getMarket(uint256 marketId)
        external
        view
        returns (
            string memory question,
            uint8 outcomes,
            uint256 closeTime,
            uint256 resolveTime,
            bool resolved,
            bool cancelled,
            uint8 winningOutcome,
            uint256 marketTotalStaked,
            uint256[3] memory outcomeStakes
        )
    {
        Market storage m = markets[marketId];
        return (
            m.question,
            m.outcomes,
            m.closeTime,
            m.resolveTime,
            m.resolved,
            m.cancelled,
            m.winningOutcome,
            m.totalStaked,
            m.outcomeStakes
        );
    }

    function getUserBet(uint256 marketId, uint8 outcome, address user) external view returns (uint256) {
        return bets[marketId][outcome][user];
    }

    receive() external payable {}
}
