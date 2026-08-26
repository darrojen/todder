// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Lifecycle states for a Bequest plan.
enum State {
    None, // never registered
    Active, // owner is checking in on schedule
    Locked, // a check-in window elapsed; assets frozen, second verification in flight
    Distributable // lock period elapsed without verification; kin may claim
}

/// @notice A single beneficiary and their share, in basis points (10_000 == 100%).
struct Kin {
    address account;
    uint16 sharesBps;
}

/// @notice An owner's inheritance configuration and lifecycle timestamps.
struct Plan {
    uint64 checkInInterval; // how often the owner must prove liveness
    uint64 lockPeriod; // grace window after a missed check-in before distribution
    uint64 lastCheckIn; // timestamp of the most recent successful check-in
    uint64 lockedAt; // when the plan entered Locked (0 while Active)
    State state; // last *materialized* state (see previewState for the live value)
    bytes32 contactHash; // commitment to off-chain contact details; never plaintext
}

interface IBequestRegistry {
    function planOf(address owner) external view returns (Plan memory);

    function kinOf(address owner) external view returns (Kin[] memory);

    function sharesOf(address owner, address kin) external view returns (uint16);

    function previewState(address owner) external view returns (State);

    function isDistributable(address owner) external view returns (bool);
}
