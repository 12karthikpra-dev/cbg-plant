import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { Response } from 'express';

export async function streamExcelReport(
  res: Response,
  params: {
    filename: string;
    sheetName: string;
    columns: Array<{ header: string; key: string; width?: number }>;
    rows: Array<Record<string, unknown>>;
  }
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GreenGrid BioEnergy ERP';
  wb.created = new Date();
  const sheet = wb.addWorksheet(params.sheetName);
  sheet.columns = params.columns;
  for (const r of params.rows) {
    sheet.addRow(r);
  }
  sheet.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${params.filename}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

export function streamCsvReport(
  res: Response,
  params: { filename: string; headers: string[]; rows: Array<Array<string | number | null>> }
): void {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [params.headers.map(esc).join(','), ...params.rows.map((r) => r.map(esc).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${params.filename}.csv"`);
  res.send(lines.join('\n'));
}

export function streamSummaryPdf(
  res: Response,
  params: { filename: string; title: string; subtitle: string; sections: Array<{ heading: string; lines: string[] }> }
): void {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${params.filename}.pdf"`);
  const doc = new PDFDocument({ margin: 48, size: 'A4' });
  doc.pipe(res);

  doc.fillColor('#124734').fontSize(18).text('GREENGRID BIOENERGY — MANAGEMENT REPORT');
  doc.fillColor('#63716A').fontSize(10).text(params.subtitle);
  doc.moveDown(0.5);
  doc.strokeColor('#DFE6E1').moveTo(48, doc.y).lineTo(547, doc.y).stroke();
  doc.moveDown(0.8);
  doc.fillColor('#17251F').fontSize(14).text(params.title);
  doc.moveDown(0.8);

  for (const sec of params.sections) {
    doc.fillColor('#124734').fontSize(12).text(sec.heading);
    doc.moveDown(0.2);
    doc.fillColor('#17251F').fontSize(10);
    for (const line of sec.lines) {
      doc.text(`• ${line}`);
    }
    doc.moveDown(0.8);
  }
  doc.end();
}
