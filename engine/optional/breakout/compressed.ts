// SPDX-License-Identifier: MIT
// The same gzip capability used by the base campus asset loader.
export async function expandAsset(encoded:string){
  const bytes=Uint8Array.from(atob(encoded),s=>s.charCodeAt(0))
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}
