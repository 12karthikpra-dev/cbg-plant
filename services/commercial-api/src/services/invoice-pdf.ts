import PDFDocument from 'pdfkit';
import type { Response } from 'express';

export interface InvoicePdfInput {
  invoiceRef: string;
  orderRef: string;
  issuedAt: string;
  buyerName: string;
  buyerGstin?: string | null;
  buyerAddress?: string | null;
  productName: string;
  quantityKg: number;
  unitRatePaise: number;
  subtotalPaise: number;
  freightPaise: number;
  discountPaise: number;
  gstPaise: number;
  totalPaise: number;
  gstRateBps: number;
}

function inr(paise: number): string {
  return `INR ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function streamInvoicePdf(res: Response, data: InvoicePdfInput): void {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${data.invoiceRef}.pdf"`);

  const doc = new PDFDocument({ margin: 48, size: 'A4' });
  doc.pipe(res);

  doc.fillColor('#124734').fontSize(18).text('GREENGRID BIOENERGY PVT. LTD.');
  doc.fillColor('#63716A').fontSize(9).text('Compressed Biogas (IS 16087:2016) Manufacturing & B2B Supply');
  doc.moveDown(0.5);
  doc.strokeColor('#DFE6E1').moveTo(48, doc.y).lineTo(547, doc.y).stroke();
  doc.moveDown(0.8);

  doc.fillColor('#17251F').fontSize(14).text(`TAX INVOICE — ${data.invoiceRef}`);
  doc.fontSize(10).fillColor('#63716A');
  doc.text(`Order Reference: ${data.orderRef}`);
  doc.text(`Issued At: ${new Date(data.issuedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`);
  doc.moveDown(0.8);

  doc.fillColor('#17251F').fontSize(11).text('Billed To:');
  doc.fontSize(10).text(data.buyerName);
  if (data.buyerGstin) doc.text(`GSTIN: ${data.buyerGstin}`);
  if (data.buyerAddress) doc.text(data.buyerAddress);
  doc.moveDown(1);

  doc.rect(48, doc.y, 499, 24).fill('#E8F0EA');
  const headerY = doc.y - 17;
  doc.fillColor('#124734').fontSize(9);
  doc.text('Description', 56, headerY);
  doc.text('Qty (kg)', 260, headerY);
  doc.text('Rate', 340, headerY);
  doc.text('Amount', 440, headerY);
  doc.moveDown(1);

  const rowY = doc.y;
  doc.fillColor('#17251F').fontSize(10);
  doc.text(data.productName, 56, rowY, { width: 195 });
  doc.text(String(data.quantityKg), 260, rowY);
  doc.text(inr(data.unitRatePaise), 340, rowY);
  doc.text(inr(data.subtotalPaise), 440, rowY);
  doc.moveDown(2);

  doc.strokeColor('#DFE6E1').moveTo(300, doc.y).lineTo(547, doc.y).stroke();
  doc.moveDown(0.5);
  doc.fontSize(10);
  doc.text(`Subtotal: ${inr(data.subtotalPaise)}`, 320);
  if (data.discountPaise > 0) doc.text(`Volume Discount: -${inr(data.discountPaise)}`, 320);
  doc.text(`Cascade Freight: ${inr(data.freightPaise)}`, 320);
  doc.text(`Applicable GST (${(data.gstRateBps / 100).toFixed(1)}%): ${inr(data.gstPaise)}`, 320);
  doc.moveDown(0.3);
  doc.fillColor('#124734').fontSize(12).text(`Total Payable: ${inr(data.totalPaise)}`, 320);

  doc.moveDown(2);
  doc.fillColor('#63716A').fontSize(8).text('System-generated GST invoice. Subject to realization of payment / approved credit terms.');
  doc.end();
}
