import { getRandomBytesAsync } from "expo-crypto";

import type { RandomBytes } from "../application/ports";

/** Random bytes from the secure random source of the system. */
export const randomBytes: RandomBytes = (count) => getRandomBytesAsync(count);
