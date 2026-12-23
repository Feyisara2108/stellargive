// Deployment constants with no Stellar SDK dependency, so layout-level UI
// (Footer, Navbar) can read them without pulling the SDK into every route.

import { logger } from "./logger";
import { isValidContractAddress } from "./strkey";

const DEFAULT_CONTRACT_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const DEFAULT_RPC_URL = "http://localhost:8000/rpc";
const configuredContractId = process.env.NEXT_PUBLIC_CONTRACT_ID;
const configuredRpcUrl = process.env.NEXT_PUBLIC_SOROBAN_RPC_URL;
const isProduction = process.env.NODE_ENV === "production";

if (isProduction) {
  if (!configuredContractId) {
    logger.error("NEXT_PUBLIC_CONTRACT_ID is missing.");
  } else if (!isValidContractAddress(configuredContractId)) {
    logger.error("NEXT_PUBLIC_CONTRACT_ID is invalid; expected a valid Stellar contract ID.");
  }

  if (!configuredRpcUrl) {
    logger.error("NEXT_PUBLIC_SOROBAN_RPC_URL is missing.");
  } else {
    try {
      new URL(configuredRpcUrl);
    } catch {
      logger.error("NEXT_PUBLIC_SOROBAN_RPC_URL is invalid; expected a valid URL.");
    }
  }
}

export const CONTRACT_ID = configuredContractId || DEFAULT_CONTRACT_ID;
export const RPC_URL = configuredRpcUrl || DEFAULT_RPC_URL;
