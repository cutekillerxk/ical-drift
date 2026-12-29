import { run } from "./compare.ts";
import type { Request } from "./model.ts";

self.onmessage = ({ data }: MessageEvent<Request>) => self.postMessage(run(data));
