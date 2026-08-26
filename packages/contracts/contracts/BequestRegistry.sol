// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

import {IBequestRegistry, State, Kin, Plan} from "./IBequestRegistry.sol";

/**
 * @title BequestRegistry
 * @notice Proof-of-life registry for the Bequest inheritance protocol (Todder).
 *
 * An Owner registers a check-in interval, a lock (grace) period, and a set of
 * beneficiaries ("Kin") with percentage shares. The Owner must periodically
 * prove liveness. The lifecycle is:
 *
 *   Active --(interval elapsed w/o check-in)--> Locked --(lock elapsed)--> Distributable
 *      ^                                          |
 *      +------------(successful check-in)---------+
 *
 * Distributable is terminal: once kin can claim, the plan cannot be revived.
 *
 * @dev State is *derived* from timestamps, so reads are always correct without
 *      anyone paying gas to advance the machine (`previewState`). `poke()` exists
 *      to materialize a transition on-chain and emit the corresponding event for
 *      off-chain indexers. Contract logic always trusts `previewState`, never the
 *      stored `state` field, so a plan behaves correctly even if never poked.
 */
contract BequestRegistry is IBequestRegistry, AccessControl, Pausable {
    // ---------------------------------------------------------------- constants

    bytes32 public constant RELAYER_ROLE = keccak256("RELAYER_ROLE");

    uint16 public constant TOTAL_BPS = 10_000;

    /// @dev Lower bounds are deliberately small so the flow is demoable in a
    ///      live presentation. Production deployments should raise these.
    uint64 public constant MIN_INTERVAL = 1 minutes;
    uint64 public constant MAX_INTERVAL = 365 days;
    uint64 public constant MIN_LOCK_PERIOD = 1 minutes;
    uint64 public constant MAX_LOCK_PERIOD = 365 days;

    /// @dev Bounds loop cost in `_setKin` and in the vault's claim enumeration.
    uint256 public constant MAX_KIN = 50;

    // ------------------------------------------------------------------ storage

    mapping(address owner => Plan) private _plans;
    mapping(address owner => Kin[]) private _kin;
    mapping(address owner => mapping(address kin => uint16 sharesBps)) private _sharesOf;

    // ------------------------------------------------------------------- events

    event Registered(
        address indexed owner,
        uint64 checkInInterval,
        uint64 lockPeriod,
        uint256 kinCount,
        bytes32 contactHash
    );
    event CheckedIn(address indexed owner, address indexed caller, uint64 timestamp, bool recoveredFromLock);
    event Locked(address indexed owner, uint64 lockedAt, uint64 distributableAt);
    event Reactivated(address indexed owner, uint64 timestamp);
    event BecameDistributable(address indexed owner, uint64 timestamp);
    event KinUpdated(address indexed owner, uint256 kinCount);
    event ScheduleUpdated(address indexed owner, uint64 checkInInterval, uint64 lockPeriod);
    event ContactHashUpdated(address indexed owner, bytes32 contactHash);

    // ------------------------------------------------------------------- errors

    error AlreadyRegistered();
    error NotRegistered();
    error PlanNotActive();
    error AlreadyDistributable();
    error NoKin();
    error TooManyKin();
    error LengthMismatch();
    error ZeroKinAddress();
    error OwnerCannotBeKin();
    error ZeroShare();
    error DuplicateKin();
    error SharesMustSumTo100();
    error IntervalOutOfRange();
    error LockPeriodOutOfRange();

    // -------------------------------------------------------------- constructor

    /// @param admin Receives DEFAULT_ADMIN_ROLE and the initial RELAYER_ROLE.
    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RELAYER_ROLE, admin);
    }

    // ---------------------------------------------------------------
    //                          registration
    // ---------------------------------------------------------------

    /**
     * @notice Register the caller as an Owner with a full inheritance plan.
     * @param checkInInterval Seconds between required proofs of life.
     * @param lockPeriod Seconds assets stay frozen after a missed check-in
     *        before becoming claimable by Kin.
     * @param kinAccounts Beneficiary addresses. Supports N beneficiaries.
     * @param sharesBps Share per beneficiary in basis points; must sum to 10_000.
     * @param contactHash Commitment (e.g. keccak256(phone|email|salt)) to the
     *        Owner's contact details. Plaintext contact info is deliberately
     *        kept off-chain — a public contract is a permanent doxx vector.
     */
    function register(
        uint64 checkInInterval,
        uint64 lockPeriod,
        address[] calldata kinAccounts,
        uint16[] calldata sharesBps,
        bytes32 contactHash
    ) external whenNotPaused {
        if (_plans[msg.sender].state != State.None) revert AlreadyRegistered();
        _validateSchedule(checkInInterval, lockPeriod);

        _plans[msg.sender] = Plan({
            checkInInterval: checkInInterval,
            lockPeriod: lockPeriod,
            lastCheckIn: uint64(block.timestamp),
            lockedAt: 0,
            state: State.Active,
            contactHash: contactHash
        });

        _setKin(msg.sender, kinAccounts, sharesBps);

        emit Registered(msg.sender, checkInInterval, lockPeriod, kinAccounts.length, contactHash);
    }

    /// @notice Replace the caller's beneficiary set. Only while Active.
    function updateKin(address[] calldata kinAccounts, uint16[] calldata sharesBps) external whenNotPaused {
        _requireActive(msg.sender);
        _setKin(msg.sender, kinAccounts, sharesBps);
        emit KinUpdated(msg.sender, kinAccounts.length);
    }

    /// @notice Change the caller's timing parameters. Only while Active.
    function updateSchedule(uint64 checkInInterval, uint64 lockPeriod) external whenNotPaused {
        _requireActive(msg.sender);
        _validateSchedule(checkInInterval, lockPeriod);

        Plan storage p = _plans[msg.sender];
        p.checkInInterval = checkInInterval;
        p.lockPeriod = lockPeriod;
        // Restart the clock so a shortened interval can't retroactively lock the owner.
        p.lastCheckIn = uint64(block.timestamp);

        emit ScheduleUpdated(msg.sender, checkInInterval, lockPeriod);
    }

    /// @notice Update the off-chain contact commitment. Only while Active.
    function updateContactHash(bytes32 contactHash) external whenNotPaused {
        _requireActive(msg.sender);
        _plans[msg.sender].contactHash = contactHash;
        emit ContactHashUpdated(msg.sender, contactHash);
    }

    // ---------------------------------------------------------------
    //                          check-in
    // ---------------------------------------------------------------

    /**
     * @notice Owner's direct "I'm alive" proof. Callable any time before the
     *         plan becomes Distributable — both on schedule and to recover
     *         from Locked.
     * @dev This path deliberately bypasses the relayer entirely, so an offline
     *      or censoring relayer can never strand a live Owner who holds keys.
     */
    function checkIn() external whenNotPaused {
        _checkIn(msg.sender, msg.sender);
    }

    /**
     * @notice Relayer reports a successful off-chain 2FA (phone + email) check-in.
     * @dev Trust assumption documented in docs/TRUST_MODEL.md. The relayer can
     *      only ever *refresh* liveness; it has no power to cause a distribution.
     */
    function relayerCheckIn(address owner) external onlyRole(RELAYER_ROLE) whenNotPaused {
        _checkIn(owner, msg.sender);
    }

    function _checkIn(address owner, address caller) private {
        Plan storage p = _plans[owner];
        if (p.state == State.None) revert NotRegistered();

        State live = _derive(p);
        // Distributable is terminal: kin may already have claimed.
        if (live == State.Distributable) revert AlreadyDistributable();

        bool recovered = live == State.Locked;

        p.lastCheckIn = uint64(block.timestamp);
        p.lockedAt = 0;
        p.state = State.Active;

        emit CheckedIn(owner, caller, uint64(block.timestamp), recovered);
        if (recovered) emit Reactivated(owner, uint64(block.timestamp));
    }

    /**
     * @notice Permissionless: materialize any elapsed transition and emit its
     *         event. Anyone may call (watcher, kin, a good samaritan).
     * @dev Purely for observability — protocol logic reads `previewState`, so
     *      calling this is never required for correctness.
     */
    function poke(address owner) public {
        Plan storage p = _plans[owner];
        if (p.state == State.None) revert NotRegistered();

        State live = _derive(p);
        if (live == p.state) return;

        if (live == State.Locked) {
            uint64 lockedAt = p.lastCheckIn + p.checkInInterval;
            p.lockedAt = lockedAt;
            p.state = State.Locked;
            emit Locked(owner, lockedAt, lockedAt + p.lockPeriod);
        } else if (live == State.Distributable) {
            // Reachable straight from Active if nobody poked during the lock window.
            if (p.lockedAt == 0) p.lockedAt = p.lastCheckIn + p.checkInInterval;
            p.state = State.Distributable;
            emit BecameDistributable(owner, uint64(block.timestamp));
        }
    }

    /// @notice Batch form of {poke} for the off-chain watcher.
    function pokeMany(address[] calldata owners) external {
        for (uint256 i = 0; i < owners.length; ++i) {
            poke(owners[i]);
        }
    }

    // ---------------------------------------------------------------
    //                          views
    // ---------------------------------------------------------------

    /// @notice The live state, derived from timestamps regardless of last poke.
    function previewState(address owner) public view returns (State) {
        return _derive(_plans[owner]);
    }

    function isDistributable(address owner) external view returns (bool) {
        return _derive(_plans[owner]) == State.Distributable;
    }

    /// @notice Stored plan. `state` is the last materialized value; prefer {previewState}.
    function planOf(address owner) external view returns (Plan memory) {
        return _plans[owner];
    }

    function kinOf(address owner) external view returns (Kin[] memory) {
        return _kin[owner];
    }

    function kinCountOf(address owner) external view returns (uint256) {
        return _kin[owner].length;
    }

    function sharesOf(address owner, address kin) external view returns (uint16) {
        return _sharesOf[owner][kin];
    }

    /**
     * @notice Countdown data for the dashboard.
     * @return checkInDeadline When the next proof of life is due (0 once locked).
     * @return distributableAt When kin may begin claiming (0 while Active).
     */
    function deadlinesOf(address owner) external view returns (uint64 checkInDeadline, uint64 distributableAt) {
        Plan memory p = _plans[owner];
        if (p.state == State.None) return (0, 0);

        State live = _derive(p);
        if (live == State.Active) {
            return (p.lastCheckIn + p.checkInInterval, 0);
        }

        uint64 lockedAt = p.lockedAt == 0 ? p.lastCheckIn + p.checkInInterval : p.lockedAt;
        return (0, lockedAt + p.lockPeriod);
    }

    // ---------------------------------------------------------------
    //                          admin
    // ---------------------------------------------------------------

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------
    //                          internals
    // ---------------------------------------------------------------

    /// @dev The single source of truth for the state machine.
    function _derive(Plan memory p) private view returns (State) {
        if (p.state == State.None || p.state == State.Distributable) return p.state;

        // When Active, the lock clock starts at the missed deadline — not "now" —
        // so skipping the poke can never grant the Owner extra grace time.
        uint64 lockedAt = p.state == State.Locked ? p.lockedAt : p.lastCheckIn + p.checkInInterval;

        if (block.timestamp >= uint256(lockedAt) + p.lockPeriod) return State.Distributable;
        if (block.timestamp >= lockedAt) return State.Locked;
        return State.Active;
    }

    function _requireActive(address owner) private view {
        Plan memory p = _plans[owner];
        if (p.state == State.None) revert NotRegistered();
        if (_derive(p) != State.Active) revert PlanNotActive();
    }

    function _validateSchedule(uint64 checkInInterval, uint64 lockPeriod) private pure {
        if (checkInInterval < MIN_INTERVAL || checkInInterval > MAX_INTERVAL) revert IntervalOutOfRange();
        if (lockPeriod < MIN_LOCK_PERIOD || lockPeriod > MAX_LOCK_PERIOD) revert LockPeriodOutOfRange();
    }

    function _setKin(address owner, address[] calldata accounts, uint16[] calldata sharesBps) private {
        if (accounts.length == 0) revert NoKin();
        if (accounts.length > MAX_KIN) revert TooManyKin();
        if (accounts.length != sharesBps.length) revert LengthMismatch();

        // Clear the previous set so stale share lookups can't survive an update.
        Kin[] storage previous = _kin[owner];
        for (uint256 i = 0; i < previous.length; ++i) {
            delete _sharesOf[owner][previous[i].account];
        }
        delete _kin[owner];

        uint256 total;
        for (uint256 i = 0; i < accounts.length; ++i) {
            address account = accounts[i];
            uint16 share = sharesBps[i];

            if (account == address(0)) revert ZeroKinAddress();
            if (account == owner) revert OwnerCannotBeKin();
            if (share == 0) revert ZeroShare();
            // Non-zero share already recorded in this pass => duplicate entry.
            if (_sharesOf[owner][account] != 0) revert DuplicateKin();

            _sharesOf[owner][account] = share;
            _kin[owner].push(Kin({account: account, sharesBps: share}));
            total += share;
        }

        if (total != TOTAL_BPS) revert SharesMustSumTo100();
    }
}
