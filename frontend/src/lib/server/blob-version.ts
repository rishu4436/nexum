import "server-only";
import { HttpError } from "./request-body";

// Compressed Blob GETs can return W/"version". The write API expects the quoted
// storage version from the same response. A later HEAD could race another writer.
export function blobVersion(etag:string) {
  if(!etag)throw new HttpError(503,"Storage version unavailable. Please refresh.");
  if(etag.startsWith("W/")){
    if(!/^W\/"[^"]+"$/.test(etag))throw new HttpError(503,"Invalid storage version. Please refresh.");
    return etag.slice(2);
  }
  return etag;
}
