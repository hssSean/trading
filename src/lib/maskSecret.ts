/** 設定頁：含密鑰的網址預設遮住（?secret=... 之後整段換成圓點）；複製時仍用完整網址 */
export const MASK = '••••••••';
export const maskUrlSecret = (url: string): string => url.replace(/secret=.*$/, `secret=${MASK}`);
export const maskValue = (v: string, show: boolean): string => (show ? v : MASK);
