import { analyze } from './analysis'

self.onmessage = ({ data }: MessageEvent<Float32Array>) => {
  try {
    self.postMessage({ result: analyze(data) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
