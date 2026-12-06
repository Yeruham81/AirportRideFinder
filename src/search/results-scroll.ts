// A one-shot browser UI intent. Never persisted or used to authorize quotes.
let pending:string|undefined;
export function requestResultsScroll(id:string|undefined){
  if(typeof window!=="undefined")pending=id;
}
export function cancelResultsScroll(id:string|undefined){
  if(pending===id)pending=undefined;
}
export function consumeResultsScroll(id:string|undefined):boolean{
  if(typeof window==="undefined"||!id||pending!==id)return false;
  pending=undefined;
  return true;
}
