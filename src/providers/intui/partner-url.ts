export function validIntuiPartnerUrl(raw:unknown):string|null {
  if(typeof raw!=="string" || raw.length>8192 || /[\u0000-\u0020\u007f\\]/.test(raw))return null;
  try {
    const u=new URL(raw);
    return u.protocol==="https:" && ["intui.tpk.lv","intui.tp.st","intui.tpo.li","intui.tp.media"].includes(u.hostname) &&
      !u.username && !u.password && !u.port && !u.hash && u.pathname!=="/" ? raw:null;
  }catch{return null;}
}
