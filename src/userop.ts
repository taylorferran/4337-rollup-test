// src/userop.ts
import type { Address, Hex } from "viem";
import { encodeFunctionData, padHex, toHex } from "viem";
import { simpleAccountAbi } from "./abis";

// --- EIP-712 domain for EntryPoint v0.8 ---
export const userOpEip712Domain = (chainId: number, entryPoint: Address) => ({
  name: "EntryPoint",
  version: "0.8",
  chainId,
  verifyingContract: entryPoint,
});

// The EIP-712 "PackedUserOperation" / "UserOperation" typed struct in v0.7/v0.8
export const userOpTypes = {
  UserOperation: [
    { name: "sender", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "initCode", type: "bytes" },
    { name: "callData", type: "bytes" },
    { name: "accountGasLimits", type: "bytes32" },
    { name: "preVerificationGas", type: "uint256" },
    { name: "gasFees", type: "bytes32" },
    { name: "paymasterAndData", type: "bytes" },
  ] as const,
};

// Pack helpers for v0.7/0.8
export function packAccountGasLimits(verificationGasLimit: bigint, callGasLimit: bigint): Hex {
  // (verification << 128) | call
  const hi = verificationGasLimit << 128n;
  const lo = callGasLimit & ((1n << 128n) - 1n);
  return padHex(toHex(hi | lo), { size: 32 });
}

export function packGasFees(maxPriorityFeePerGas: bigint, maxFeePerGas: bigint): Hex {
  // (maxPriority << 128) | maxFee
  const hi = maxPriorityFeePerGas << 128n;
  const lo = maxFeePerGas & ((1n << 128n) - 1n);
  return padHex(toHex(hi | lo), { size: 32 });
}

// Build callData for "send two ETH transfers" via SimpleAccount.executeBatch
export function buildExecuteBatchCalldata(
  recipients: Address[],
  values: bigint[],
): Hex {
  const funcs = recipients.map(() => "0x" as Hex); // empty calldata – just send value
  return encodeFunctionData({
    abi: simpleAccountAbi,
    functionName: "executeBatch",
    args: [recipients, values, funcs],
  });
}

// Build callData for single ERC20 transfer via SimpleAccount.execute
export function buildSingleExecuteCalldata(
  tokenAddress: Address,
  recipient: Address,
  amount: bigint,
): Hex {
  console.log("=== BUILDING SINGLE EXECUTE CALLDATA ===");
  console.log("Token address:", tokenAddress);
  console.log("Recipient:", recipient);
  console.log("Amount:", amount.toString());
  
  // ERC20 transfer function signature: transfer(address to, uint256 amount)
  const transferCalldata = encodeFunctionData({
    abi: [
      {
        name: "transfer",
        type: "function",
        inputs: [
          { name: "to", type: "address" },
          { name: "amount", type: "uint256" }
        ],
        outputs: [{ name: "", type: "bool" }],
        stateMutability: "nonpayable"
      }
    ],
    functionName: "transfer",
    args: [recipient, amount],
  });
  
  console.log("Transfer calldata:", transferCalldata);

  const executeCalldata = encodeFunctionData({
    abi: simpleAccountAbi,
    functionName: "execute",
    args: [tokenAddress, 0n, transferCalldata],
  });
  
  console.log("Final execute calldata:", executeCalldata);
  return executeCalldata;
}

// COMMENTED OUT: Batch transfer approach (executeBatch has issues)
// This function was attempting to use executeBatch() but that function has authorization problems
// Keep this code for future reference when implementing proper batch solutions
/*
export function buildMultiTransferCalldata(
  tokenAddress: Address,
  recipients: Address[],
  amounts: bigint[],
): Hex {
  console.log("=== BUILDING MULTI-TRANSFER CALLDATA (BATCH TRANSFER SOLUTION) ===");
  console.log("Token address:", tokenAddress);
  console.log("Recipients:", recipients);
  console.log("Amounts:", amounts.map(a => a.toString()));
  console.log("SOLUTION: Use executeBatch() to call token contract multiple times");
  
  // Build individual transfer calldatas
  const transferCalldatas = recipients.map((recipient, i) => {
    const transferCalldata = encodeFunctionData({
      abi: [
        {
          name: "transfer",
          type: "function",
          inputs: [
            { name: "to", type: "address" },
            { name: "amount", type: "uint256" }
          ],
          outputs: [{ name: "", type: "bool" }],
          stateMutability: "nonpayable"
        }
      ],
      functionName: "transfer",
      args: [recipient, amounts[i]],
    });
    return transferCalldata;
  });

  // Create arrays for executeBatch: all calls to same token contract with 0 value
  const tokenAddresses = recipients.map(() => tokenAddress);
  const values = recipients.map(() => 0n);
  
  // Build executeBatch calldata
  const batchCalldata = encodeFunctionData({
    abi: simpleAccountAbi,
    functionName: "executeBatch",
    args: [tokenAddresses, values, transferCalldatas],
  });
  
  console.log("Final executeBatch calldata:", batchCalldata);
  return batchCalldata;
}
*/

// Temporary replacement: Use single execute() call (this works reliably)
export function buildMultiTransferCalldata(
  tokenAddress: Address,
  recipients: Address[],
  amounts: bigint[],
): Hex {
  console.log("=== TEMPORARY SINGLE TRANSFER (executeBatch issues) ===");
  console.log("Using first recipient only:", recipients[0]);
  console.log("Amount:", amounts[0].toString());
  
  // For now, just do a single transfer to the first recipient
  return buildSingleExecuteCalldata(tokenAddress, recipients[0], amounts[0]);
}

// Build callData for ERC20 transfers via SimpleAccount.executeBatch
export function buildERC20BatchCalldata(
  tokenAddress: Address,
  recipients: Address[],
  amounts: bigint[],
): Hex {
  console.log("=== BUILDING ERC20 BATCH CALLDATA ===");
  console.log("Token address:", tokenAddress);
  console.log("Recipients:", recipients);
  console.log("Amounts:", amounts.map(a => a.toString()));
  
  // ERC20 transfer function signature: transfer(address to, uint256 amount)
  const transferCalldata = recipients.map((recipient, i) => {
    const calldata = encodeFunctionData({
      abi: [
        {
          name: "transfer",
          type: "function",
          inputs: [
            { name: "to", type: "address" },
            { name: "amount", type: "uint256" }
          ],
          outputs: [{ name: "", type: "bool" }],
          stateMutability: "nonpayable"
        }
      ],
      functionName: "transfer",
      args: [recipient, amounts[i]],
    });
    console.log(`Transfer ${i} calldata:`, calldata);
    return calldata;
  });

  const tokenAddresses = recipients.map(() => tokenAddress);
  const values = recipients.map(() => 0n); // No ETH value for ERC20 transfers
  
  console.log("Token addresses array:", tokenAddresses);
  console.log("Values array:", values.map(v => v.toString()));
  console.log("Transfer calldata array:", transferCalldata);

  const batchCalldata = encodeFunctionData({
    abi: simpleAccountAbi,
    functionName: "executeBatch",
    args: [tokenAddresses, values, transferCalldata],
  });
  
  console.log("Final executeBatch calldata:", batchCalldata);
  return batchCalldata;
}
