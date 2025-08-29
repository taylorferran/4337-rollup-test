// src/config.ts
export const CHAIN_ID = 66666;

// Your custom chain RPC (optional for reads; MetaMask can supply a signer transport)
export const RPC_URL = "http://57.129.73.144:31133/"; // <-- put your RPC if you want chain add/switch

// Your actual deployed EntryPoint:
export const ENTRY_POINT = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";
export const SIMPLE_ACCOUNT_FACTORY = "0x13E9ed32155810FDbd067D4522C492D6f68E5944";

// Two sample recipients; change in the UI if you like
export const DEFAULT_RECIPIENTS = [
  "0x000000000000000000000000000000000000dEaD",
  "0x000000000000000000000000000000000000bEEF",
];

// USDC token contract address
export const USDC_ADDRESS = "0xB64F139094bFFdF506986E528b013F55689990c5";