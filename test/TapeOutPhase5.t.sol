// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {TapeOutEval} from "../src/TapeOutEval.sol";
import {PolicyInput} from "../src/PolicyInput.sol";
import {TapeOutGateHook} from "../src/TapeOutGateHook.sol";
import {TapeOutDecisionAdapter} from "../src/TapeOutDecisionAdapter.sol";
import {MockProcessor} from "./utils/MockProcessor.sol";
import {PolicyCircuitCompiler as C} from "./utils/PolicyCircuitCompiler.sol";

/// circuitInfo returns a 200 KB blob (constructor "return bomb").
contract InfoBombProcessor {
    function circuitInfo(uint256) external pure returns (uint256, uint256, uint256, uint256) {
        assembly { return(0, 200000) }
    }
    function eval(uint256, bytes calldata) external pure returns (bytes memory) { return hex"01"; }
}

/// circuitInfo returns fewer than 64 bytes.
contract ShortInfoProcessor {
    fallback() external { assembly { mstore(0, 32) return(0, 32) } }
}

contract EvalHarness {
    function decide(address proc, bytes memory input, uint256 gasLimit) external view returns (bool) {
        return TapeOutEval.decide(proc, 1, input, gasLimit);
    }
    function rawStaticUncapped(address target, bytes calldata data) external view returns (bool ok, uint256 used) {
        uint256 g = gasleft();
        (ok,) = target.staticcall(data);
        used = g - gasleft();
    }
}

/// Phase 5 regression tests that need no fork: constructor bounds, STATICCALL write semantics, casts,
/// and fixtures that pin the template compiler output for the TypeScript port.
contract TapeOutPhase5Test is Test {
    address constant PM = address(0xBEEF);
    uint256 constant GAS_LIMIT = 700_000;

    // ---------------------------------------------------------------- constructor return data (issue 2)
    function test_p5_01_constructorInfoBombBounded() public {
        InfoBombProcessor bomb = new InfoBombProcessor();
        uint256 g = gasleft();
        // 200 KB of zeros decodes as nIn = 0: rejected, and only 64 bytes were ever copied.
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.InvalidCircuit.selector, 1));
        new TapeOutGateHook(PM, address(bomb), 1, GAS_LIMIT, 1000, 1e15);
        uint256 used = g - gasleft();
        console2.log("constructor gas against 200KB circuitInfo", used);
        assertLt(used, GAS_LIMIT + 200_000, "constructor copied unbounded return data");
    }

    function test_p5_02_constructorShortInfoRejected() public {
        ShortInfoProcessor s = new ShortInfoProcessor();
        vm.expectRevert(abi.encodeWithSelector(TapeOutDecisionAdapter.InvalidCircuit.selector, 7));
        new TapeOutGateHook(PM, address(s), 7, GAS_LIMIT, 1000, 1e15);
    }

    function test_p5_03_constructorAcceptsWellFormedMock() public {
        MockProcessor m = new MockProcessor(); // circuitInfo = (32, 1, 0, 208)
        TapeOutGateHook h = new TapeOutGateHook(PM, address(m), 1, GAS_LIMIT, 1000, 1e15);
        assertEq(h.INPUT_BYTES(), 4);
    }

    // ---------------------------------------------------------------- state write under STATICCALL (issue 3)
    /// Phase 4 test_08 showed "abnormal" gas: a write inside STATICCALL is an exceptional halt that burns
    /// ALL gas forwarded to the callee. That is EVM behaviour, not a bug. TapeOutEval forwards a capped
    /// budget, so the cost of a hostile/state-writing processor is bounded by that cap.
    function test_p5_04_stateWriteGasIsBoundedByCap() public {
        MockProcessor m = new MockProcessor();
        m.setMode(MockProcessor.Mode.WRITE_STATE);
        EvalHarness h = new EvalHarness();

        uint256 g = gasleft();
        vm.expectRevert(TapeOutEval.CircuitCallFailed.selector);
        h.decide(address(m), hex"00", 100_000);
        uint256 capped = g - gasleft();

        (bool ok, uint256 uncapped) = h.rawStaticUncapped{gas: 5_000_000}(address(m), abi.encodeWithSignature("eval(uint256,bytes)", 1, hex"00"));
        assertFalse(ok, "write must fail under STATICCALL");
        console2.log("capped decide() gas  (cap 100k)", capped);
        console2.log("uncapped staticcall gas (5M sent)", uncapped);
        assertLt(capped, 100_000 + 60_000, "capped path exceeded its bound");
        assertGt(uncapped, 4_000_000, "uncapped write should burn ~all forwarded gas (documents EVM behaviour)");
    }

    function test_p5_05_insufficientGasRevertsInsteadOfFalse() public {
        MockProcessor m = new MockProcessor();
        EvalHarness h = new EvalHarness();
        // with less than cap*64/63 available the library refuses to call, so an OOG can never read as "deny"
        (bool ok, bytes memory ret) = address(h).call{gas: 150_000}(abi.encodeCall(h.decide, (address(m), hex"00", 700_000)));
        assertFalse(ok);
        assertEq(bytes4(ret), TapeOutEval.InsufficientGasForCircuit.selector);
    }

    // ---------------------------------------------------------------- casts and boundaries (issue 4)
    function testFuzz_p5_06_encodeNeverTruncates(uint256 size, uint256 mins, bool zf, bool exin) public pure {
        bytes memory e = PolicyInput.encode(size, zf, exin, mins, 5);
        uint256 v;
        for (uint256 i = 0; i < 5; i++) v |= uint256(uint8(e[i])) << (8 * i);
        uint256 s = size > 0xFFFF ? 0xFFFF : size;
        uint256 t = mins > 0xFFFF ? 0xFFFF : mins;
        assertEq(v & 0xFFFF, s);
        assertEq((v >> 16) & 1, zf ? 1 : 0);
        assertEq((v >> 17) & 1, exin ? 1 : 0);
        assertEq((v >> 18) & 0xFFFF, t);
        assertEq(v >> 34, 0, "bits above 34 must be zero");
    }

    function testFuzz_p5_07_sizeUnitsCeilSaturate(uint256 amount, uint256 unit) public pure {
        unit = bound(unit, 1, type(uint128).max);
        uint256 s = PolicyInput.sizeUnits(amount, unit);
        assertLe(s, 0xFFFF);
        if (s < 0xFFFF) {
            assertGe(s * unit, amount, "not rounded up");
            if (s > 0) assertLt((s - 1) * unit, amount, "rounded up too far");
        }
    }

    function test_p5_08_maxInputBytes() public pure {
        // MAX_BITS = 34 => ceil(34/8) = 5, so the uint8 nBytes cast in the hook is safe.
        assertEq((PolicyInput.MAX_BITS + 7) / 8, 5);
    }

    // ---------------------------------------------------------------- compiler fixtures for the web port
    /// Writes netlists that the TypeScript compiler must reproduce byte-for-byte (app/test/fixtures).
    function test_p5_09_compilerFixtures() public {
        string memory out = "{";
        bytes memory nl;
        uint32 nIn;
        (nl, nIn) = C.sizeLe(1000);
        out = string.concat(out, _entry("sizeLe_1000", nl, nIn), ",");
        (nl, nIn) = C.sizeLe(0);
        out = string.concat(out, _entry("sizeLe_0", nl, nIn), ",");
        (nl, nIn) = C.sizeLe(65534);
        out = string.concat(out, _entry("sizeLe_65534", nl, nIn), ",");
        (nl, nIn) = C.sizeLe(12345);
        out = string.concat(out, _entry("sizeLe_12345", nl, nIn), ",");
        (nl, nIn) = C.sizeLeExactInDir(1000, true);
        out = string.concat(out, _entry("dir_1000_true", nl, nIn), ",");
        (nl, nIn) = C.sizeLeExactInDir(777, false);
        out = string.concat(out, _entry("dir_777_false", nl, nIn), ",");
        (nl, nIn) = C.launchGuard(100, 15, 5000);
        out = string.concat(out, _entry("lg_100_15_5000", nl, nIn), ",");
        (nl, nIn) = C.launchGuard(1, 1, 65534);
        out = string.concat(out, _entry("lg_1_1_65534", nl, nIn), ",");
        (nl, nIn) = C.launchGuard(250, 60, 2500);
        out = string.concat(out, _entry("lg_250_60_2500", nl, nIn));
        out = string.concat(out, "}");
        vm.writeFile("app/test/fixtures/solidity-netlists.json", out);
        (nl,) = C.launchGuard(100, 15, 5000);
        assertEq(nl.length / 7, 141);
    }

    /// Reverse direction: the netlists the TypeScript compiler produced (app/test/compiler.test.ts writes
    /// ts-netlists.json) must equal the Solidity compiler's output. Skips with a log if the file is absent.
    function test_p5_10_tsNetlistsMatchSolidity() public {
        string memory path = "app/test/fixtures/ts-netlists.json";
        if (!vm.exists(path)) {
            console2.log("ts-netlists.json not found: run `npm test` in app/ first");
            return;
        }
        string memory j = vm.readFile(path);
        bytes memory nl;
        (nl,) = C.sizeLe(1000);
        assertEq(vm.parseJsonBytes(j, ".sizeLe_1000.netlist"), nl);
        (nl,) = C.sizeLe(0);
        assertEq(vm.parseJsonBytes(j, ".sizeLe_0.netlist"), nl);
        (nl,) = C.sizeLe(65534);
        assertEq(vm.parseJsonBytes(j, ".sizeLe_65534.netlist"), nl);
        (nl,) = C.sizeLe(12345);
        assertEq(vm.parseJsonBytes(j, ".sizeLe_12345.netlist"), nl);
        (nl,) = C.sizeLeExactInDir(1000, true);
        assertEq(vm.parseJsonBytes(j, ".dir_1000_true.netlist"), nl);
        (nl,) = C.sizeLeExactInDir(777, false);
        assertEq(vm.parseJsonBytes(j, ".dir_777_false.netlist"), nl);
        (nl,) = C.launchGuard(100, 15, 5000);
        assertEq(vm.parseJsonBytes(j, ".lg_100_15_5000.netlist"), nl);
        (nl,) = C.launchGuard(1, 1, 65534);
        assertEq(vm.parseJsonBytes(j, ".lg_1_1_65534.netlist"), nl);
        (nl,) = C.launchGuard(250, 60, 2500);
        assertEq(vm.parseJsonBytes(j, ".lg_250_60_2500.netlist"), nl);
    }

    function _entry(string memory name, bytes memory nl, uint32 nIn) internal pure returns (string memory) {
        return string.concat(
            '"', name, '":{"nIn":', vm.toString(uint256(nIn)), ',"gates":', vm.toString(nl.length / 7),
            ',"netlist":"', vm.toString(nl), '","keccak":"', vm.toString(keccak256(nl)), '"}'
        );
    }
}
