// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

import {IBequestRegistry, State, Kin} from "./IBequestRegistry.sol";

/**
 * @title BequestVault
 * @notice Escrow for a Bequest Owner's assets: the native coin (HSK on
 *         HashKey Chain) and any ERC-20.
 *
 * Freeze semantics, driven entirely by {BequestRegistry}:
 *   - Active        deposits ok, withdrawals ok
 *   - Locked        deposits ok, withdrawals REVERT (assets frozen)
 *   - Distributable deposits revert, Kin claim their shares independently
 *
 * @dev Each Kin claims on their own, in their own transaction — no single
 *      "distribute to everyone" call is needed, and one unreachable Kin can
 *      never block the others.
 *
 * @dev SNAPSHOTTING: the first claim for a given asset freezes that asset's
 *      balance into `snapshotOf`. Every share is then computed against the
 *      snapshot rather than the live balance. Without this, the first claimer
 *      would shrink the pool and later Kin would be silently underpaid.
 *      Because sum(floor(snapshot * bpsᵢ / 10_000)) <= snapshot for shares
 *      totalling 10_000, payouts can never exceed the escrowed balance; any
 *      sub-wei rounding dust simply remains in the vault.
 */
contract BequestVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @dev Sentinel asset id for the chain's native coin (HSK).
    address public constant NATIVE = address(0);

    uint16 private constant TOTAL_BPS = 10_000;

    /// @dev EIP-712 typehash for a gasless claim authorisation signed by a Kin.
    bytes32 private constant CLAIM_TYPEHASH =
        keccak256("Claim(address owner,address asset,address kin,uint256 deadline)");

    /*
     * EIP-712 domain, hand-rolled rather than inherited from OpenZeppelin's
     * {EIP712}. That base transitively pulls in utils/Bytes.sol, which uses the
     * Cancun-only `mcopy` opcode; hand-rolling keeps this deployable on any
     * EVM ≥ Shanghai without assuming HashKey Chain has Cancun activated. The
     * separator is cached and rebuilt only if the chain id changes (a fork), so
     * signatures stay bound to one chain. Domain = ("BequestVault","1").
     */
    bytes32 private constant _DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private immutable _cachedDomainSeparator;
    uint256 private immutable _cachedChainId;

    IBequestRegistry public immutable registry;

    /// @notice owner => asset => escrowed amount still held for that owner.
    mapping(address owner => mapping(address asset => uint256)) public balanceOf;

    /// @notice owner => asset => balance frozen at first claim (0 until then).
    mapping(address owner => mapping(address asset => uint256)) public snapshotOf;
    mapping(address owner => mapping(address asset => bool)) public snapshotTaken;

    /// @notice owner => asset => kin => already claimed?
    mapping(address owner => mapping(address asset => mapping(address kin => bool))) public claimed;

    /// @dev Distinct assets ever deposited by an owner, for UI enumeration.
    mapping(address owner => address[]) private _assets;
    mapping(address owner => mapping(address asset => bool)) private _assetKnown;

    // ------------------------------------------------------------------- events

    event Deposited(address indexed owner, address indexed asset, uint256 amount, address indexed from);
    event Withdrawn(address indexed owner, address indexed asset, uint256 amount);
    event SnapshotTaken(address indexed owner, address indexed asset, uint256 amount);
    event Claimed(address indexed owner, address indexed asset, address indexed kin, uint256 amount, uint16 sharesBps);

    // ------------------------------------------------------------------- errors

    error ZeroAmount();
    error ZeroAddress();
    error NotRegistered();
    error AssetsFrozen();
    error PlanIsDistributable();
    error NotDistributable();
    error NotKin();
    error AlreadyClaimed();
    error NothingToClaim();
    error InsufficientBalance();
    error NativeTransferFailed();
    error SignatureExpired();
    error InvalidSignature();

    constructor(address registry_) {
        if (registry_ == address(0)) revert ZeroAddress();
        registry = IBequestRegistry(registry_);

        _cachedChainId = block.chainid;
        _cachedDomainSeparator = _buildDomainSeparator();
    }

    // ---------------------------------------------------------------
    //                          deposits
    // ---------------------------------------------------------------

    /// @notice Escrow native HSK for the caller's own plan.
    function depositNative() external payable {
        _depositNativeFor(msg.sender);
    }

    /**
     * @notice Escrow native HSK on another Owner's behalf (e.g. a family member
     *         topping up). Credited to `owner`, claimable only by their Kin.
     */
    function depositNativeFor(address owner) external payable {
        _depositNativeFor(owner);
    }

    function _depositNativeFor(address owner) private {
        if (msg.value == 0) revert ZeroAmount();
        _requireAcceptingDeposits(owner);
        _credit(owner, NATIVE, msg.value);
        emit Deposited(owner, NATIVE, msg.value, msg.sender);
    }

    /// @notice Escrow an ERC-20 for the caller's own plan. Requires prior approve().
    function depositERC20(address token, uint256 amount) external {
        depositERC20For(msg.sender, token, amount);
    }

    /// @notice Escrow an ERC-20 on another Owner's behalf.
    function depositERC20For(address owner, address token, uint256 amount) public {
        if (token == NATIVE) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        _requireAcceptingDeposits(owner);

        // Credit the amount actually received so fee-on-transfer tokens can't
        // over-credit the owner and leave the vault unable to pay every Kin.
        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - before;
        if (received == 0) revert ZeroAmount();

        _credit(owner, token, received);
        emit Deposited(owner, token, received, msg.sender);
    }

    // ---------------------------------------------------------------
    //                          withdrawals (owner)
    // ---------------------------------------------------------------

    /**
     * @notice Withdraw escrowed assets. Permitted only while the plan is Active —
     *         a missed check-in freezes the vault, which is what makes the
     *         inheritance guarantee meaningful.
     */
    function withdraw(address asset, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();

        State live = registry.previewState(msg.sender);
        if (live == State.None) revert NotRegistered();
        if (live != State.Active) revert AssetsFrozen();

        uint256 held = balanceOf[msg.sender][asset];
        if (amount > held) revert InsufficientBalance();

        balanceOf[msg.sender][asset] = held - amount;
        emit Withdrawn(msg.sender, asset, amount);

        _payout(asset, msg.sender, amount);
    }

    // ---------------------------------------------------------------
    //                          claims (kin)
    // ---------------------------------------------------------------

    /**
     * @notice Claim the caller's share of one of `owner`'s escrowed assets.
     * @dev Callable only once the plan is Distributable, only by a registered
     *      Kin, and only once per (owner, asset, kin).
     */
    function claim(address owner, address asset) public nonReentrant returns (uint256 amount) {
        return _claim(owner, asset, msg.sender);
    }

    /**
     * @notice Gasless claim. A relayer submits a Kin's EIP-712 signature and pays
     *         the gas; the funds still transfer to the Kin, never to the relayer.
     *         This is what lets a beneficiary inherit with an empty wallet — the
     *         common case, since the whole point is that they weren't planning
     *         around this address.
     * @dev The signature authorises exactly one (owner, asset, kin) payout and is
     *      spent by the `claimed` mapping: a second submission reverts
     *      AlreadyClaimed, so no separate nonce is needed. `deadline` bounds how
     *      long a signature stays live. The relayer is trustless here — it can
     *      only deliver a payout the Kin already authorised to their own address.
     */
    function claimFor(
        address owner,
        address asset,
        address kin,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant returns (uint256 amount) {
        if (block.timestamp > deadline) revert SignatureExpired();

        bytes32 structHash = keccak256(abi.encode(CLAIM_TYPEHASH, owner, asset, kin, deadline));
        address signer = ECDSA.recover(_hashTypedData(structHash), signature);
        if (signer != kin) revert InvalidSignature();

        return _claim(owner, asset, kin);
    }

    /// @dev Shared claim logic. `kin` is the authorised beneficiary and payee;
    ///      callers must have already established that authorisation (msg.sender
    ///      for {claim}, a verified signature for {claimFor}).
    function _claim(address owner, address asset, address kin) private returns (uint256 amount) {
        if (!registry.isDistributable(owner)) revert NotDistributable();

        uint16 bps = registry.sharesOf(owner, kin);
        if (bps == 0) revert NotKin();
        if (claimed[owner][asset][kin]) revert AlreadyClaimed();

        uint256 snapshot = _takeSnapshot(owner, asset);

        amount = (snapshot * bps) / TOTAL_BPS;
        if (amount == 0) revert NothingToClaim();

        // Mark claimed and debit before transferring (checks-effects-interactions).
        claimed[owner][asset][kin] = true;
        balanceOf[owner][asset] -= amount;

        emit Claimed(owner, asset, kin, amount, bps);

        _payout(asset, kin, amount);
    }

    /**
     * @notice Claim the caller's share of every asset `owner` escrowed.
     * @dev Skips assets already claimed or rounding to zero, so one dust asset
     *      can't revert the whole batch.
     */
    function claimAll(address owner) external returns (uint256 claimedCount) {
        if (!registry.isDistributable(owner)) revert NotDistributable();
        if (registry.sharesOf(owner, msg.sender) == 0) revert NotKin();

        address[] memory assets = _assets[owner];
        for (uint256 i = 0; i < assets.length; ++i) {
            address asset = assets[i];
            if (claimed[owner][asset][msg.sender]) continue;
            if (claimableOf(owner, asset, msg.sender) == 0) continue;
            claim(owner, asset);
            ++claimedCount;
        }
    }

    // ---------------------------------------------------------------
    //                          views
    // ---------------------------------------------------------------

    /// @notice Distinct assets escrowed by `owner` (index 0 may be NATIVE).
    function assetsOf(address owner) external view returns (address[] memory) {
        return _assets[owner];
    }

    function assetCountOf(address owner) external view returns (uint256) {
        return _assets[owner].length;
    }

    /**
     * @notice What `kin` would receive from `owner`'s `asset` right now.
     * @dev Returns 0 if not yet distributable, not a Kin, or already claimed.
     *      Uses the snapshot once one exists so the figure never drifts as
     *      other Kin claim.
     */
    function claimableOf(address owner, address asset, address kin) public view returns (uint256) {
        if (!registry.isDistributable(owner)) return 0;

        uint16 bps = registry.sharesOf(owner, kin);
        if (bps == 0) return 0;
        if (claimed[owner][asset][kin]) return 0;

        uint256 basis = snapshotTaken[owner][asset] ? snapshotOf[owner][asset] : balanceOf[owner][asset];
        return (basis * bps) / TOTAL_BPS;
    }

    // ---------------------------------------------------------------
    //                          internals
    // ---------------------------------------------------------------

    /// @notice EIP-712 domain separator for this vault on this chain.
    /// @dev Exposed so wallets/tooling can cross-check what they're signing.
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparator();
    }

    function _domainSeparator() private view returns (bytes32) {
        // Reuse the cached separator unless the chain forked under us.
        return block.chainid == _cachedChainId ? _cachedDomainSeparator : _buildDomainSeparator();
    }

    function _buildDomainSeparator() private view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    _DOMAIN_TYPEHASH,
                    keccak256(bytes("BequestVault")),
                    keccak256(bytes("1")),
                    block.chainid,
                    address(this)
                )
            );
    }

    /// @dev EIP-712 digest: keccak256("\x19\x01" ‖ domainSeparator ‖ structHash).
    function _hashTypedData(bytes32 structHash) private view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
    }

    function _takeSnapshot(address owner, address asset) private returns (uint256 snapshot) {
        if (snapshotTaken[owner][asset]) return snapshotOf[owner][asset];

        snapshot = balanceOf[owner][asset];
        if (snapshot == 0) revert NothingToClaim();

        snapshotOf[owner][asset] = snapshot;
        snapshotTaken[owner][asset] = true;
        emit SnapshotTaken(owner, asset, snapshot);
    }

    function _credit(address owner, address asset, uint256 amount) private {
        balanceOf[owner][asset] += amount;
        if (!_assetKnown[owner][asset]) {
            _assetKnown[owner][asset] = true;
            _assets[owner].push(asset);
        }
    }

    function _payout(address asset, address to, uint256 amount) private {
        if (asset == NATIVE) {
            (bool ok, ) = payable(to).call{value: amount}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            IERC20(asset).safeTransfer(to, amount);
        }
    }

    function _requireAcceptingDeposits(address owner) private view {
        State live = registry.previewState(owner);
        if (live == State.None) revert NotRegistered();
        // Once shares are being claimed the snapshot is fixed; a late deposit
        // would be unclaimable and effectively burnt.
        if (live == State.Distributable) revert PlanIsDistributable();
    }
}
