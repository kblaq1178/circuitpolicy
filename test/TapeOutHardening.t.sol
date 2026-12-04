// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {TapeOutGateHook} from "../src/TapeOutGateHook.sol";
import {ConfigurableSizeCapHook} from "../src/ConfigurableSizeCapHook.sol";
import {TapeOutEval} from "../src/TapeOutEval.sol";
import {PolicyInput} from "../src/PolicyInput.sol";
import {MockProcessor} from "./utils/MockProcessor.sol";

/// Phase 4B correctness and security tests. Hooks are called directly as the PoolManager would
/// (vm.prank), against the REAL TapeGate processor on the pinned fork.
contract TapeOutHardeningTest is Test {
    address constant POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;
    address constant PROC_TG = 0xB57A16b229594393D6aed95FD3279442c470De8d;
    uint256 constant DEFAULT_FORK_BLOCK = 77_561_888;
    uint256 constant UNIT = 1e15;
    uint16 constant CAP = 1000;
    uint256 constant GAS_LIMIT = 700_000;

    TapeOutGateHook tape;
    ConfigurableSizeCapHook sol;
    PoolKey key;

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("xlayer"), vm.envOr("FORK_BLOCK", DEFAULT_FORK_BLOCK));
        tape = new TapeOutGateHook(POOL_MANAGER, PROC_TG, 1, GAS_LIMIT, CAP, UNIT);
        sol = new ConfigurableSizeCapHook(POOL_MANAGER, CAP, UNIT);
        key = PoolKey(Currency.wrap(address(1)), Currency.wrap(address(2)), 3000, 60, IHooks(address(0)));
    }

    function _callTape(int256 amt, bool zf) internal returns (bool ok, bytes memory ret) {
        vm.prank(POOL_MANAGER);
        (ok, ret) = address(tape).call(abi.encodeCall(tape.beforeSwap, (address(this), key, TapeOutGateHook.HookSwapParams(zf, amt, 0), "")));
    }

    function _callSol(int256 amt, bool zf) internal returns (bool ok, bytes memory ret) {
        vm.prank(POOL_MANAGER);
        (ok, ret) = address(sol).call(abi.encodeCall(sol.beforeSwap, (address(this), key, ConfigurableSizeCapHook.HookSwapParams(zf, amt, 0), "")));
    }

    // --- rounding: the 4A floor allowed up to (UNIT - 1) wei above the cap; ceil closes it
    function test_roundingClosesSubUnitGap() public {
        int256 atCap = -int256(uint256(CAP) * UNIT);
        (bool a,) = _callTape(atCap, true);
        (bool b,) = _callTape(atCap - 1, true); // 1 wei above the cap
        assertTrue(a, "exactly at cap must pass");
        assertFalse(b, "1 wei above cap must fail (was allowed with floor rounding)");
        (bool c,) = _callSol(atCap - 1, true);
        assertFalse(c, "benchmark must match");
    }

    // --- equivalence fuzz: TapeOut hook and Solidity benchmark agree, and both match the spec
    function testFuzz_equivalenceWithBenchmark(uint128 amount, bool exactIn, bool zf) public {
        vm.assume(amount > 0);
        int256 amt = exactIn ? -int256(uint256(amount)) : int256(uint256(amount));
        (bool okT,) = _callTape(amt, zf);
        (bool okS,) = _callSol(amt, zf);
        bool expected = PolicyInput.sizeUnits(amount, UNIT) <= CAP;
        assertEq(okT, expected, "TapeOut hook != spec");
        assertEq(okS, expected, "Solidity hook != spec");
    }

    // --- exact-output swaps are capped on the specified (output) amount
    function test_exactOutputSemantics() public {
        (bool small,) = _callTape(0.5e18, true);
        (bool big,) = _callTape(2e18, true);
        assertTrue(small);
        assertFalse(big);
    }

    // --- casting: int256.min cannot be negated; must fail closed in both hooks
    function test_int256MinFailsClosed() public {
        (bool okT,) = _callTape(type(int256).min, true);
        (bool okS,) = _callSol(type(int256).min, true);
        assertFalse(okT);
        assertFalse(okS);
    }

    // --- saturation: values far above 16 bits saturate to 0xFFFF (never truncate to a small number)
    function test_saturationNotTruncation() public {
        // 65,537 units would truncate to 1 under a 16-bit mask; must be rejected
        (bool ok,) = _callTape(-int256(65_537 * UNIT), true);
        assertFalse(ok);
        assertEq(PolicyInput.sizeUnits(65_537 * UNIT, UNIT), 0xFFFF);
    }

    // --- constructor validation
    function test_constructorRejectsBadParams() public {
        vm.expectRevert(TapeOutGateHook.BadPolicy.selector);
        new TapeOutGateHook(address(0), PROC_TG, 1, GAS_LIMIT, CAP, UNIT);
        vm.expectRevert(TapeOutGateHook.BadPolicy.selector);
        new TapeOutGateHook(POOL_MANAGER, PROC_TG, 1, GAS_LIMIT, CAP, 0);
        vm.expectRevert(TapeOutGateHook.BadPolicy.selector);
        new TapeOutGateHook(POOL_MANAGER, PROC_TG, 1, GAS_LIMIT, type(uint16).max, UNIT);
        vm.expectRevert(ConfigurableSizeCapHook.ZeroAddress.selector);
        new ConfigurableSizeCapHook(address(0), CAP, UNIT);
    }

    // --- return bomb: a 200 KB return is rejected without copying it; caller gas stays bounded
    function test_returnBombBounded() public {
        MockProcessor mock = new MockProcessor();
        TapeOutGateHook h = new TapeOutGateHook(POOL_MANAGER, address(mock), 1, GAS_LIMIT, CAP, UNIT);
        mock.setMode(MockProcessor.Mode.BIG_RETURN);
        uint256 g = gasleft();
        vm.prank(POOL_MANAGER);
        (bool ok, bytes memory ret) = address(h).call(abi.encodeCall(h.beforeSwap, (address(this), key, TapeOutGateHook.HookSwapParams(true, -1e15, 0), "")));
        uint256 used = g - gasleft();
        assertFalse(ok);
        assertEq(bytes4(ret), TapeOutEval.UnexpectedOutput.selector);
        assertLt(used, GAS_LIMIT + 150_000, "return bomb consumed caller gas beyond the circuit budget");
        console2.log("gas used against 200KB return", used);
    }

    // --- benchmark emits ownership and cap events (trust changes are observable)
    function test_benchmarkEvents() public {
        vm.expectEmit(address(sol));
        emit ConfigurableSizeCapHook.CapUpdated(CAP, 2000);
        sol.setCap(2000);
        vm.expectEmit(address(sol));
        emit ConfigurableSizeCapHook.OwnershipTransferred(address(this), address(0));
        sol.renounceOwnership();
        vm.expectRevert(ConfigurableSizeCapHook.NotOwner.selector);
        sol.setCap(1);
    }
}
