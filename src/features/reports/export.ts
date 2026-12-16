export type ReportTrip = {
  name: string; destination: string; currency: string; start_date: string; end_date: string; estimated_budget_minor?: number|null;
};
export type ReportExpense = {
  title: string; category: string; amount_minor: number; expense_date: string; paid_by: string;
};
export type ReportBalance = { user_id: string; net_minor: number };
export type ReportMember = { user_id: string; profiles?: { full_name?: string | null; email?: string | null } | null };

const safeFilename = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip";
const memberName = (id: string, members: ReportMember[]) => {
  const member = members.find(item => item.user_id === id);
  return member?.profiles?.full_name || member?.profiles?.email || "Trip member";
};

// jsPDF's built-in fonts have no ₹ glyph (it prints as "¹"), so the PDF uses "Rs." / the currency code instead.
export function formatPdfMoney(minor: number, currency: string): string {
  const n = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(minor) / 100);
  return (minor < 0 ? "-" : "") + (currency === "INR" ? "Rs. " : currency + " ") + n;
}
const prettyDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const CATEGORY_LABEL: Record<string, string> = { food: "Food & dining", transport: "Transport", stay: "Stay", activities: "Activities", shopping: "Shopping", other: "Other" };

// The report still downloads if the logo can't be fetched (offline, tests).
async function loadLogo(): Promise<string | null> {
  try {
    const res = await fetch("/icon-192.png");
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return "data:image/png;base64," + btoa(bin);
  } catch { return null; }
}

export async function exportTripPdf(args: {
  trip: ReportTrip; expenses: ReportExpense[]; balances: ReportBalance[]; members: ReportMember[];
}) {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const { trip, expenses, balances, members } = args;
  const W = 210, M = 14, CW = W - M * 2;
  const money = (minor: number) => formatPdfMoney(minor, trip.currency);
  const total = expenses.reduce((sum, item) => sum + Number(item.amount_minor), 0);
  const PURPLE: [number, number, number] = [99, 82, 232], INK: [number, number, number] = [24, 20, 41], MUTED: [number, number, number] = [110, 105, 135];
  const LINE: [number, number, number] = [229, 226, 242], SOFT: [number, number, number] = [246, 245, 252];
  const GREEN: [number, number, number] = [16, 150, 105], RED: [number, number, number] = [214, 60, 80];

  // ---- Header band ----
  doc.setFillColor(...PURPLE); doc.rect(0, 0, W, 44, "F");
  doc.setFillColor(255, 255, 255); doc.setGState(new (doc as any).GState({ opacity: 0.12 })); doc.circle(W - 14, 6, 34, "F"); doc.setGState(new (doc as any).GState({ opacity: 1 }));
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  const logo = await loadLogo();
  if (logo) doc.addImage(logo, "PNG", M, 6.5, 9, 9);
  doc.text("TRIPSPLIT  ·  EXPENSE REPORT", logo ? M + 12 : M, 13);
  doc.setFontSize(24); doc.text(doc.splitTextToSize(trip.name, CW)[0], M, 26);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  doc.text(trip.destination + "   |   " + prettyDate(trip.start_date) + " - " + prettyDate(trip.end_date), M, 35);

  // ---- Summary cards ----
  const cards: Array<[string, string, string?]> = [["TOTAL SPENT", money(total)], ["EXPENSES", String(expenses.length)]];
  if (trip.estimated_budget_minor != null) {
    const left = trip.estimated_budget_minor - total;
    cards.push([left >= 0 ? "BUDGET LEFT" : "OVER BUDGET", money(Math.abs(left)), left >= 0 ? "ok" : "bad"]);
  } else cards.push(["PER MEMBER", money(members.length ? Math.round(total / members.length) : 0)]);
  const cw = (CW - 8) / 3;
  cards.forEach(([label, value, tone], i) => {
    const x = M + i * (cw + 4);
    doc.setFillColor(...SOFT); doc.setDrawColor(...LINE); doc.roundedRect(x, 52, cw, 24, 3, 3, "FD");
    doc.setTextColor(...MUTED); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.text(label, x + 5, 59);
    doc.setTextColor(...(tone === "bad" ? RED : tone === "ok" ? GREEN : INK)); doc.setFontSize(14); doc.text(value, x + 5, 69);
  });

  let y = 88;
  const heading = (text: string) => { doc.setTextColor(...INK); doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(text, M, y); y += 3; doc.setDrawColor(...PURPLE); doc.setLineWidth(0.6); doc.line(M, y, M + 12, y); doc.setLineWidth(0.2); y += 7; };
  const ensure = (h: number) => { if (y + h > 276) { doc.addPage(); y = 18; return true; } return false; };

  // ---- Where the money went ----
  if (expenses.length) {
    const byCat = new Map<string, number>();
    for (const e of expenses) byCat.set(e.category, (byCat.get(e.category) ?? 0) + Number(e.amount_minor));
    const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    ensure(14 + cats.length * 9); heading("Where the money went");
    const colors: Array<[number, number, number]> = [[99, 82, 232], [236, 72, 153], [249, 115, 22], [16, 185, 129], [59, 130, 246], [148, 163, 184]];
    cats.forEach(([cat, value], i) => {
      const pct = total ? value / total : 0;
      doc.setTextColor(...INK); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(CATEGORY_LABEL[cat] ?? cat, M, y + 3);
      doc.setFillColor(...LINE); doc.roundedRect(M + 38, y, 84, 4, 2, 2, "F");
      doc.setFillColor(...colors[i % colors.length]); doc.roundedRect(M + 38, y, Math.max(2, 84 * pct), 4, 2, 2, "F");
      doc.setTextColor(...MUTED); doc.text(Math.round(pct * 100) + "%", M + 126, y + 3);
      doc.setTextColor(...INK); doc.setFont("helvetica", "bold"); doc.text(money(value), W - M, y + 3, { align: "right" });
      y += 9;
    });
    y += 6;
  }

  // ---- Expense table ----
  const col = { date: M + 3, title: M + 30, cat: M + 92, paid: M + 120, amt: W - M - 3 };
  const tableHead = () => {
    doc.setFillColor(...INK); doc.rect(M, y, CW, 8, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(8);
    doc.text("DATE", col.date, y + 5.3); doc.text("DESCRIPTION", col.title, y + 5.3); doc.text("CATEGORY", col.cat, y + 5.3); doc.text("PAID BY", col.paid, y + 5.3); doc.text("AMOUNT", col.amt, y + 5.3, { align: "right" });
    y += 8;
  };
  ensure(30); heading("All expenses"); tableHead();
  expenses.forEach((e, i) => {
    if (ensure(9)) tableHead();
    if (i % 2 === 0) { doc.setFillColor(...SOFT); doc.rect(M, y, CW, 8, "F"); }
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    doc.text(new Date(e.expense_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" }), col.date, y + 5.3);
    doc.setTextColor(...INK); doc.text(doc.splitTextToSize(e.title, 58)[0], col.title, y + 5.3);
    doc.setTextColor(...MUTED); doc.text(CATEGORY_LABEL[e.category] ?? e.category, col.cat, y + 5.3);
    doc.text(doc.splitTextToSize(memberName(e.paid_by, members), 32)[0], col.paid, y + 5.3);
    doc.setTextColor(...INK); doc.setFont("helvetica", "bold"); doc.text(money(Number(e.amount_minor)), col.amt, y + 5.3, { align: "right" });
    y += 8;
  });
  doc.setDrawColor(...INK); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); doc.setLineWidth(0.2);
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...INK);
  doc.text("Total", col.paid, y + 6); doc.text(money(total), col.amt, y + 6, { align: "right" });
  y += 16;

  // ---- Who owes whom ----
  ensure(24 + balances.length * 9); heading("Who owes what");
  for (const balance of balances) {
    ensure(10);
    const net = Number(balance.net_minor);
    const name = memberName(balance.user_id, members);
    doc.setFillColor(...SOFT); doc.roundedRect(M, y, CW, 9, 2, 2, "F");
    doc.setFillColor(...PURPLE); doc.circle(M + 6, y + 4.5, 3, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.text(name.slice(0, 1).toUpperCase(), M + 6, y + 5.6, { align: "center" });
    doc.setTextColor(...INK); doc.setFontSize(9.5); doc.text(name, M + 13, y + 5.8);
    const tone = net > 0 ? GREEN : net < 0 ? RED : MUTED;
    doc.setTextColor(...tone);
    doc.text((net > 0 ? "gets back  " : net < 0 ? "owes  " : "all settled  ") + (net === 0 ? "" : money(Math.abs(net))), W - M - 4, y + 5.8, { align: "right" });
    y += 11;
  }

  // ---- Footer on every page ----
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setDrawColor(...LINE); doc.line(M, 284, W - M, 284);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    doc.text("Made with TripSplit  ·  " + new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) + "  ·  For information only. It doesn't prove any payment was made.", M, 289);
    doc.text("Page " + p + " of " + pages, W - M, 289, { align: "right" });
  }
  doc.save(safeFilename(trip.name) + "-expense-report.pdf");
}

export async function exportTripExcel(args: {
  trip: ReportTrip; expenses: ReportExpense[]; balances: ReportBalance[]; members: ReportMember[];
}) {
  const { default: ExcelJS } = await import("exceljs");
  const { trip, expenses, balances, members } = args;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TripSplit";
  workbook.created = new Date();

  const expenseSheet = workbook.addWorksheet("Expenses");
  expenseSheet.columns = [
    { header: "Date", key: "date", width: 16 },
    { header: "Description", key: "title", width: 34 },
    { header: "Category", key: "category", width: 18 },
    { header: "Paid by", key: "paidBy", width: 24 },
    { header: "Amount (" + trip.currency + ")", key: "amount", width: 18 }
  ];
  expenseSheet.addRows(expenses.map(item => ({
    date: item.expense_date,
    title: item.title,
    category: item.category,
    paidBy: memberName(item.paid_by, members),
    amount: Number(item.amount_minor) / 100
  })));
  expenseSheet.getRow(1).font = { bold: true };
  expenseSheet.views = [{ state: "frozen", ySplit: 1 }];

  const balanceSheet = workbook.addWorksheet("Balances");
  balanceSheet.columns = [
    { header: "Member", key: "member", width: 28 },
    { header: "Net balance (" + trip.currency + ")", key: "balance", width: 24 },
    { header: "Position", key: "position", width: 18 }
  ];
  balanceSheet.addRows(balances.map(item => ({
    member: memberName(item.user_id, members),
    balance: Number(item.net_minor) / 100,
    position: Number(item.net_minor) > 0 ? "Receivable" : Number(item.net_minor) < 0 ? "Payable" : "Settled"
  })));
  balanceSheet.getRow(1).font = { bold: true };
  balanceSheet.views = [{ state: "frozen", ySplit: 1 }];

  const summary = workbook.addWorksheet("Trip Summary");
  summary.addRows([
    ["Trip", trip.name],
    ["Destination", trip.destination],
    ["Dates", trip.start_date + " to " + trip.end_date],
    ["Currency", trip.currency],
    ["Confirmed expense count", expenses.length],
    ["Total confirmed expenses", expenses.reduce((sum, item) => sum + Number(item.amount_minor), 0) / 100]
  ]);
  summary.getColumn(1).width = 28;
  summary.getColumn(2).width = 42;
  summary.getColumn(1).font = { bold: true };

  const logoData = await loadLogo();
  if (logoData) summary.addImage(workbook.addImage({ base64: logoData, extension: "png" }), { tl: { col: 3, row: 0 }, ext: { width: 72, height: 72 } });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename(trip.name) + "-expense-report.xlsx";
  anchor.click();
  URL.revokeObjectURL(url);
}
