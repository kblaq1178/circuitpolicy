import { parseAbi } from "viem";

export const factoryAbi = parseAbi([
  "function createCPU(string name, string symbol, string story, uint256 transistorSupply, uint256 mintPrice) payable returns (address transistors, address circuits)",
  "function deployFee() view returns (uint256)",
  "function protocolFee() view returns (uint256)",
  "function bem() view returns (address)",
  "function isCPU(address) view returns (bool)",
  "function cpuCount() view returns (uint256)",
]);

export const circuitsAbi = parseAbi([
  "function tapeout(bytes nl, uint32 nIn, uint32 nOut) payable returns (uint256)",
  "function TAPEOUT_FEE() view returns (uint256)",
  "function eval(uint256 id, bytes inputs) view returns (bytes)",
  "function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)",
  "function netlist(uint256 id) view returns (bytes)",
  "function ownerOf(uint256 id) view returns (address)",
  "function transistors() view returns (address)",
]);

export const transistorsAbi = parseAbi([
  "function mint(uint256 id, uint256 amount) payable",
  "function mintPrice() view returns (uint256)",
  "function balanceOf(address account, uint256 id) view returns (uint256)",
]);

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

const poolKey = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";

export const hookAbi = parseAbi([
  `function bindAndInitialize(${poolKey} key, uint160 sqrtPriceX96, address processor, uint256 circuitId, uint256 unit0, uint256 unit1) returns (int24 tick)`,
  `function poolIdOf(${poolKey} key) pure returns (bytes32)`,
  "function policyOf(bytes32 poolId) view returns ((address creator, address processor, uint256 circuitId, uint32 nIn, uint8 inputBytes, uint64 initTime, uint256 unit0, uint256 unit1, uint256 gasLimit, bytes32 netlistHash))",
  "function POOL_MANAGER() view returns (address)",
  "function TAPEOUT_FACTORY() view returns (address)",
  "function MAX_GATES() view returns (uint256)",
  "event PolicyBound(bytes32 indexed poolId, address indexed creator, address indexed processor, uint256 circuitId, uint256 unit0, uint256 unit1, bytes32 netlistHash, uint64 initTime)",
  "error ZeroAddress()",
  "error NotPoolManager()",
  "error WrongHook()",
  "error AlreadyBound()",
  "error BadUnit()",
  "error NotTapeOutProcessor()",
  "error UnsupportedCircuit()",
  "error NotBound()",
  "error InitializeOnlyThroughHook()",
  "error SwapRejectedByPolicy(bytes32 poolId, uint256 sizeUnits)",
  "error InsufficientGasForCircuit()",
  "error CircuitCallFailed()",
  "error UnexpectedOutput(uint256 returnSize)",
]);

export const poolManagerAbi = parseAbi([
  "event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
  "error WrappedError(address target, bytes4 selector, bytes reason, bytes details)",
  "error PoolAlreadyInitialized()",
  "error CurrenciesOutOfOrderOrEqual(address currency0, address currency1)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
]);

/** v4-core test routers (LOCAL FORK ONLY). */
export const swapRouterAbi = parseAbi([
  `function swap(${poolKey} key, (bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96) params, (bool takeClaims, bool settleUsingBurn) testSettings, bytes hookData) payable returns (int256 delta)`,
]);
export const liquidityRouterAbi = parseAbi([
  `function modifyLiquidity(${poolKey} key, (int24 tickLower, int24 tickUpper, int256 liquidityDelta, bytes32 salt) params, bytes hookData) payable returns (int256 delta)`,
]);
