// instagram-mcp/src/web/convert-aac.ts
// The same converter for browsers that can't make AAC sound by themselves, such as Firefox and Safari before 26.
import { registerAacEncoder } from "@mediabunny/aac-encoder";

registerAacEncoder();
export * from "./convert";
