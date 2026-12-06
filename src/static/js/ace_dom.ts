export interface AceDomHosts {
  outerHost: HTMLElement;
  innerHost: HTMLElement;
  outerDoc: Document;
  innerDoc: Document;
  outerWin: any;
  innerWin: any;
  isInDom: boolean;
}

let currentHosts: AceDomHosts | null = null;

export function setAceDomHosts(hosts: AceDomHosts | null) {
  currentHosts = hosts;
}

export function getAceDomHosts(): AceDomHosts | null {
  return currentHosts;
}

export function getAceOuterEl(): any {
  return currentHosts?.outerHost ?? document.getElementsByName('ace_outer')[0] ?? null;
}

export function getAceOuterDoc(): Document | null {
  if (currentHosts) return currentHosts.outerDoc;
  const el = document.getElementsByName('ace_outer')[0] as HTMLIFrameElement | undefined;
  return el?.contentDocument ?? el?.contentWindow?.document ?? null;
}

export function getAceInnerEl(): any {
  if (currentHosts) return currentHosts.innerHost;
  const outerDoc = getAceOuterDoc();
  return outerDoc?.getElementsByName('ace_inner')[0] ?? null;
}

export function getAceInnerDoc(): Document | null {
  if (currentHosts) return currentHosts.innerDoc;
  const innerEl = getAceInnerEl() as HTMLIFrameElement | null;
  return innerEl?.contentDocument ?? innerEl?.contentWindow?.document ?? null;
}
