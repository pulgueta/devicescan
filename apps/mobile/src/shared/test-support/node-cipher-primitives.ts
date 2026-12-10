import type { NodeCryptoApi } from "@/security/infrastructure/node-crypto-primitives";
import { nodeCryptoPrimitives } from "@/security/infrastructure/node-crypto-primitives";

// The app type check does not include the Node.js types, so that app code cannot use Node.js
// globals that Hermes does not have. A specifier of type `string` keeps "node:crypto" out of the
// type check. The tests prove at run time that `node:crypto` has the functions of `NodeCryptoApi`.
const NODE_CRYPTO: string = "node:crypto";
const nodeCrypto: NodeCryptoApi & { randomBytes(count: number): Uint8Array } = await import(
  NODE_CRYPTO
);

/**
 * The cipher functions of `node:crypto` (Bun has it) through the same adapter that the app uses
 * with `react-native-quick-crypto`. Only tests import this file.
 */
export const nodeCipherPrimitives = nodeCryptoPrimitives(nodeCrypto);

/** Random bytes from `node:crypto`. */
export const nodeRandomBytes = async (count: number) =>
  new Uint8Array(nodeCrypto.randomBytes(count));
