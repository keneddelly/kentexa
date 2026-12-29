import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import type { PosLanguage } from "../i18n/posTranslations";

export type PosReceipt = {
  id?: number | string; receiptNumber?: string | null; createdAt?: string | null;
  subtotal?: number; discountAmount?: number; total?: number; amountPaid?: number;
  balanceDue?: number; changeDue?: number; customerName?: string | null;
  cashierName?: string | null; items?: Array<{name?:string;productName?:string;quantity?:number;unitPrice?:number;total?:number;lineTotal?:number}>;
  payments?: Array<{method?:string;amount?:number}>;
};
export type ReceiptPaperWidth = "58mm" | "80mm";
const words = {
 en:{title:"SALES RECEIPT",date:"Date",number:"Receipt No.",cashier:"Cashier",customer:"Customer",qty:"Qty",price:"Price",amount:"Amount",subtotal:"Subtotal",discount:"Discount",total:"TOTAL",paid:"Paid",balance:"Balance due",change:"Change",thanks:"Thank you for shopping with us!"},
 sw:{title:"RISITI YA MAUZO",date:"Tarehe",number:"Namba ya risiti",cashier:"Mhudumu",customer:"Mteja",qty:"Idadi",price:"Bei",amount:"Jumla",subtotal:"Jumla ndogo",discount:"Punguzo",total:"JUMLA",paid:"Imelipwa",balance:"Deni lililobaki",change:"Chenji",thanks:"Asante kwa kufanya manunuzi nasi!"},
 fr:{title:"REÇU DE VENTE",date:"Date",number:"N° du reçu",cashier:"Caissier",customer:"Client",qty:"Qté",price:"Prix",amount:"Montant",subtotal:"Sous-total",discount:"Remise",total:"TOTAL",paid:"Payé",balance:"Solde dû",change:"Monnaie",thanks:"Merci pour votre achat !"}
};
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const tz=(v:unknown)=>"TZS "+Math.round(Number(v)||0).toLocaleString("en-US");
const paperPoints=(roll:ReceiptPaperWidth)=>roll==="58mm"?164.4:226.8;
const paperHeightPoints=(s:PosReceipt)=>Math.max(260,Math.ceil(205+(s.items?.length||0)*43+(s.payments?.length||0)*19+(s.cashierName?16:0)+(s.customerName?16:0)));
export function buildReceiptHtml(s:PosReceipt,business:string,language:PosLanguage,roll:ReceiptPaperWidth="80mm"){
 const w=words[language]||words.en, date=s.createdAt?new Date(s.createdAt):new Date();
 const dateText=Number.isNaN(date.getTime())?esc(s.createdAt):esc(date.toLocaleString());
 const rows=(s.items||[]).map(i=>{const q=Number(i.quantity)||0,p=Number(i.unitPrice)||0,a=Number(i.lineTotal??i.total??q*p);return `<tr><td colspan="3" class="item">${esc(i.name||i.productName||"Item")}</td></tr><tr><td>${q}</td><td>${tz(p)}</td><td class="right">${tz(a)}</td></tr>`;}).join("");
 const pays=(s.payments||[]).map(p=>`<div class="pair"><span>${esc(p.method||"Payment")}</span><b>${tz(p.amount)}</b></div>`).join("");
 const width=roll==="58mm"?"50mm":"72mm", font=roll==="58mm"?"10px":"11px";
 return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@page{size:${roll} ${(paperHeightPoints(s)*25.4/72).toFixed(1)}mm;margin:2mm}*{box-sizing:border-box}html,body{width:${width};margin:0;padding:0}body{font:${font} Arial,sans-serif;color:#111;overflow-wrap:anywhere}h1{text-align:center;font-size:17px;margin:0 0 4px}h2{text-align:center;font-size:12px;margin:0 0 9px}.pair{display:flex;justify-content:space-between;gap:5px;margin:4px 0}.pair span{min-width:0}.pair b{text-align:right}.meta,.totals{border-top:1px dashed #777;border-bottom:1px dashed #777;padding:6px 0}table{width:100%;table-layout:fixed;border-collapse:collapse;margin:7px 0}th{text-align:left;border-bottom:1px solid #222;padding:4px 1px}th:first-child,td:first-child{width:13%}th:nth-child(2),td:nth-child(2){width:37%}th:last-child,td:last-child{width:50%}td{padding:3px 1px;vertical-align:top;word-break:break-word}.item{font-weight:bold;padding-top:7px}.right{text-align:right}.grand{font-size:15px;border-top:1px solid #222;padding-top:7px;margin-top:7px}.thanks{text-align:center;font-weight:bold;margin-top:12px;padding-bottom:2mm}</style></head><body><h1>${esc(business||"Kentexa")}</h1><h2>${w.title}</h2><div class="meta"><div class="pair"><span>${w.number}</span><b>${esc(s.receiptNumber||s.id||"—")}</b></div><div class="pair"><span>${w.date}</span><span>${dateText}</span></div>${s.cashierName?`<div class="pair"><span>${w.cashier}</span><span>${esc(s.cashierName)}</span></div>`:""}${s.customerName?`<div class="pair"><span>${w.customer}</span><span>${esc(s.customerName)}</span></div>`:""}</div><table><thead><tr><th>${w.qty}</th><th>${w.price}</th><th class="right">${w.amount}</th></tr></thead><tbody>${rows}</tbody></table><div class="totals"><div class="pair"><span>${w.subtotal}</span><b>${tz(s.subtotal)}</b></div><div class="pair"><span>${w.discount}</span><b>${tz(s.discountAmount)}</b></div><div class="pair grand"><b>${w.total}</b><b>${tz(s.total)}</b></div>${pays}<div class="pair"><span>${w.paid}</span><b>${tz(s.amountPaid)}</b></div>${Number(s.balanceDue)>0?`<div class="pair"><span>${w.balance}</span><b>${tz(s.balanceDue)}</b></div>`:""}${Number(s.changeDue)>0?`<div class="pair"><span>${w.change}</span><b>${tz(s.changeDue)}</b></div>`:""}</div><div class="thanks">${w.thanks}</div></body></html>`;
}
export const printPosReceipt=(s:PosReceipt,b:string,l:PosLanguage,roll:ReceiptPaperWidth="80mm")=>Print.printAsync({html:buildReceiptHtml(s,b,l,roll),width:paperPoints(roll),height:paperHeightPoints(s)});
export async function sharePosReceipt(s:PosReceipt,b:string,l:PosLanguage,roll:ReceiptPaperWidth="80mm"){const f=await Print.printToFileAsync({html:buildReceiptHtml(s,b,l,roll),width:paperPoints(roll),height:paperHeightPoints(s)});if(!await Sharing.isAvailableAsync())throw new Error("Sharing is not available on this device.");await Sharing.shareAsync(f.uri,{mimeType:"application/pdf",dialogTitle:"Share sales receipt"});}
