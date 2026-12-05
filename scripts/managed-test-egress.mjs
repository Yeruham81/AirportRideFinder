// Test-only child-process preload; never used by the deployed launcher.
import { appendFileSync } from "node:fs";
const original=globalThis.fetch;
globalThis.fetch=async function(input,init){
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.origin!==process.env.ARF_TEST_LOOPBACK_ORIGIN){
    appendFileSync(process.env.ARF_TEST_EGRESS_LOG,"blocked external fetch\n");
    throw Error("External fetch blocked in managed RPC test");
  }
  return original(input,init);
};
