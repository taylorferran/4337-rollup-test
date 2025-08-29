// src/abis.ts
export const entryPointAbi = [
    // deposit & balance for funding
    { "type":"function","name":"depositTo","stateMutability":"payable","inputs":[{"name":"account","type":"address"}],"outputs":[] },
    { "type":"function","name":"balanceOf","stateMutability":"view","inputs":[{"name":"account","type":"address"}],"outputs":[{"type":"uint256"}] },
    // read nonce (EntryPoint inherits NonceManager)
    { "type":"function","name":"getNonce","stateMutability":"view","inputs":[{"name":"sender","type":"address"},{"name":"key","type":"uint192"}],"outputs":[{"type":"uint256"}]},
    // EIP-712 userOp hash (great for cross-checking)
    { "type":"function","name":"getUserOpHash","stateMutability":"view","inputs":[{"name":"userOp","type":"tuple","components":[
        {"name":"sender","type":"address"},
        {"name":"nonce","type":"uint256"},
        {"name":"initCode","type":"bytes"},
        {"name":"callData","type":"bytes"},
        {"name":"accountGasLimits","type":"bytes32"},
        {"name":"preVerificationGas","type":"uint256"},
        {"name":"gasFees","type":"bytes32"},
        {"name":"paymasterAndData","type":"bytes"},
        {"name":"signature","type":"bytes"}
    ]}],"outputs":[{"type":"bytes32"}]},
    // Submit UserOps directly (no bundler)
    { "type":"function","name":"handleOps","stateMutability":"nonpayable","inputs":[{"name":"ops","type":"tuple[]","components":[
        {"name":"sender","type":"address"},
        {"name":"nonce","type":"uint256"},
        {"name":"initCode","type":"bytes"},
        {"name":"callData","type":"bytes"},
        {"name":"accountGasLimits","type":"bytes32"},
        {"name":"preVerificationGas","type":"uint256"},
        {"name":"gasFees","type":"bytes32"},
        {"name":"paymasterAndData","type":"bytes"},
        {"name":"signature","type":"bytes"}
    ]},{"name":"beneficiary","type":"address"}],"outputs":[]},
    // Common EntryPoint errors for better debugging
    { "type":"error","name":"FailedOp","inputs":[{"name":"opIndex","type":"uint256"},{"name":"reason","type":"string"}] },
    { "type":"error","name":"SenderAddressResult","inputs":[{"name":"sender","type":"address"}] },
    { "type":"error","name":"ValidationResult","inputs":[{"name":"returnInfo","type":"tuple","components":[{"name":"preOpGas","type":"uint256"},{"name":"prefund","type":"uint256"},{"name":"sigFailed","type":"bool"},{"name":"validAfter","type":"uint48"},{"name":"validUntil","type":"uint48"},{"name":"paymasterContext","type":"bytes"}]},{"name":"senderInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]},{"name":"factoryInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]},{"name":"paymasterInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]}] },
    { "type":"error","name":"ValidationResultWithAggregation","inputs":[{"name":"returnInfo","type":"tuple","components":[{"name":"preOpGas","type":"uint256"},{"name":"prefund","type":"uint256"},{"name":"sigFailed","type":"bool"},{"name":"validAfter","type":"uint48"},{"name":"validUntil","type":"uint48"},{"name":"paymasterContext","type":"bytes"}]},{"name":"senderInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]},{"name":"factoryInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]},{"name":"paymasterInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]},{"name":"aggregatorInfo","type":"tuple","components":[{"name":"stake","type":"uint256"},{"name":"unstakeDelaySec","type":"uint256"}]}] },
  ] as const;
  
  // Common SimpleAccount (values-aware batch version)
  export const simpleAccountAbi = [
    { "type":"function","name":"execute","stateMutability":"nonpayable","inputs":[
      {"name":"dest","type":"address"},
      {"name":"value","type":"uint256"},
      {"name":"func","type":"bytes"}
    ],"outputs":[]},
    { "type":"function","name":"executeBatch","stateMutability":"nonpayable","inputs":[
      {"name":"dest","type":"address[]"},
      {"name":"value","type":"uint256[]"},
      {"name":"func","type":"bytes[]"}
    ],"outputs":[]},
    { "type":"function","name":"entryPoint","stateMutability":"view","inputs":[],"outputs":[{"type":"address"}] }
  ] as const;
  
  // SimpleAccountFactory (most forks use (owner, salt))
  export const factoryAbi = [
    { "type":"function","name":"getAddress","stateMutability":"view","inputs":[
      {"name":"owner","type":"address"},
      {"name":"salt","type":"uint256"}
    ],"outputs":[{"type":"address"}]},
    { "type":"function","name":"createAccount","stateMutability":"nonpayable","inputs":[
      {"name":"owner","type":"address"},
      {"name":"salt","type":"uint256"}
    ],"outputs":[{"type":"address"}]}
  ] as const;
  