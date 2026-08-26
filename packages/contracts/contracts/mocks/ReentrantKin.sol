// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IVault {
    function claim(address owner, address asset) external returns (uint256);
}

/**
 * @dev Malicious Kin used in tests: tries to re-enter {BequestVault.claim}
 *      from its native-coin receive hook to double-claim its share.
 *      Expected outcome: the re-entrant call reverts (ReentrancyGuard, and the
 *      `claimed` flag is already set), so the attack yields exactly one share.
 */
contract ReentrantKin {
    IVault public immutable vault;
    address public immutable owner;
    uint256 public reentryAttempts;
    bool private _attacking;

    constructor(address vault_, address owner_) {
        vault = IVault(vault_);
        owner = owner_;
    }

    function attack() external {
        _attacking = true;
        vault.claim(owner, address(0));
        _attacking = false;
    }

    receive() external payable {
        if (!_attacking) return;
        reentryAttempts += 1;
        // Swallow the revert so we can assert on the *outcome* (single payout)
        // rather than the whole attack transaction simply bubbling up.
        try vault.claim(owner, address(0)) {
            // If this ever succeeds the guard has failed.
        } catch {}
    }
}
