export type ReportTrip = {
  name: string; destination: string; currency: string; start_date: string; end_date: string; estimated_budget_minor?: number|null;
};
export type ReportExpense = {
  title: string; category: string; amount_minor: number; expense_date: string; paid_by: string;
};
export type ReportBalance = { user_id: string; net_minor: number };
export type ReportMember = { user_id: string; profiles?: { full_name?: string | null; email?: string | null } | null };

const formatMoney = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
const safeFilename = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip";
const memberName = (id: string, members: ReportMember[]) => {
  const member = members.find(item => item.user_id === id);
  return member?.profiles?.full_name || member?.profiles?.email || "Trip member";
};

export async function exportTripPdf(args: {
  trip: ReportTrip; expenses: ReportExpense[]; balances: ReportBalance[]; members: ReportMember[];
}) {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const { trip, expenses, balances, members } = args;
  const total = expenses.reduce((sum, item) => sum + Number(item.amount_minor), 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("TripSplit", 16, 19);
  doc.setFontSize(15);
  doc.text(trip.name, 16, 31);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(trip.destination + " | " + trip.start_date + " to " + trip.end_date, 16, 38);
  doc.text("Generated " + new Date().toLocaleString("en-IN"), 16, 44);
  doc.setFont("helvetica", "bold");
  doc.text("Total confirmed expenses: " + formatMoney(total, trip.currency), 16, 56);
  if (trip.estimated_budget_minor != null) {
    doc.setFont("helvetica", "normal");
    doc.text("Planned budget: " + formatMoney(trip.estimated_budget_minor, trip.currency), 16, 62);
    doc.text("Remaining budget: " + formatMoney(trip.estimated_budget_minor - total, trip.currency), 16, 68);
  }
  doc.setFontSize(12);
  doc.text("Expense ledger", 16, 69);
  let y = 77;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  for (const expense of expenses) {
    const line = new Date(expense.expense_date).toLocaleDateString("en-IN") + " | " + expense.title +
      " (" + expense.category + ") | Paid by " + memberName(expense.paid_by, members) +
      " | " + formatMoney(Number(expense.amount_minor), trip.currency);
    const wrapped = doc.splitTextToSize(line, 176);
    if (y + wrapped.length * 4 > 280) { doc.addPage(); y = 18; }
    doc.text(wrapped, 16, y);
    y += wrapped.length * 4 + 3;
  }
  if (y + 20 > 280) { doc.addPage(); y = 18; }
  y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Member balances", 16, y);
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  for (const balance of balances) {
    if (y > 280) { doc.addPage(); y = 18; }
    const net = Number(balance.net_minor);
    const status = net > 0 ? "is owed" : net < 0 ? "owes" : "settled";
    doc.text(memberName(balance.user_id, members) + " " + status + ": " + formatMoney(Math.abs(net), trip.currency), 16, y);
    y += 6;
  }
  doc.setFontSize(7);
  doc.setTextColor(120);
  doc.text("This report is informational. Suggested transfers do not prove that a payment was made.", 16, 289);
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

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename(trip.name) + "-expense-report.xlsx";
  anchor.click();
  URL.revokeObjectURL(url);
}
