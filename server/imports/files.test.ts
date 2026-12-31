import type { ColumnRole } from "../../shared/bank-files.ts";
import { readFile } from "./files.ts";

const utf8 = (text: string) => new TextEncoder().encode(text);
const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const read = (text: string, given?: readonly ColumnRole[]) => readFile(utf8(text), given);
const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return "nothing";
};

describe("CSV files", () => {
  it("reads one with lines above the names, old letters and the balance in them", () => {
    const file = readFile(
      latin(
        [
          '"Girokonto";"DE02 1203 0000 0000 2020 51"',
          '"Kontostand vom 05.03.2027:";"1.234,56 \u0080"',
          '""',
          '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempf\u00e4nger*in";"Verwendungszweck";"Betrag (\u0080)"',
          '"04.03.27";"04.03.27";"Vorgemerkt";"Lea";"Kiosk";"";"-3,20"',
          '"03.03.27";"03.03.27";"Gebucht";"Lea";"B\u00e4ckerei ""Krume""";"Danke; bis bald";"-1.012,40"',
          '"01.03.27";"02.03.27";"Gebucht";"Werk AG";"Lea";"Gehalt";"2.500,00"',
        ].join("\r\n"),
      ),
    );
    expect(file.lines).toEqual([
      ...[{ date: "2027-03-03", amount: -101_240, payee: 'Bäckerei "Krume"', ref: "" }].map(
        (l) => ({
          ...l,
          note: "Danke; bis bald",
        }),
      ),
      { date: "2027-03-01", amount: 250_000, payee: "Werk AG", note: "Gehalt", ref: "" },
    ]);
    expect(file).toMatchObject({
      account: "DE02120300000000202051",
      balance: { date: "2027-03-05", amount: 123_456 },
      pending: 1,
      unread: [],
    });
  });

  it("takes the newest balance beside the bookings, whichever way the file runs", () => {
    const rows = ["02.03.2027;Markt;-10,00;90,00", "02.03.2027;Kiosk;-5,00;85,00"];
    const head = "Buchung;Auftraggeber/Empfänger;Betrag;Saldo";
    const up = read([head, ...rows].join("\n"));
    const down = read([head, rows[1], rows[0]].join("\n"));
    expect(up.balance).toEqual({ date: "2027-03-02", amount: 8500 });
    expect(down.balance).toEqual(up.balance);
    expect(up.lines[0]?.payee).toBe("Markt");
  });

  it("knows English files with commas, months first and other currencies", () => {
    const file = read(
      [
        "Date,Name,Amount,Currency",
        '03/14/2027,Shop,"-1,234.50",EUR',
        "03/02/2027,Kiosk,-2.00,USD",
      ].join("\n"),
    );
    expect(file.lines).toMatchObject([{ date: "2027-03-14", amount: -123_450, payee: "Shop" }]);
    expect(file.currency).toBe(1);
  });

  it("reads two columns of amounts, and a sign of its own", () => {
    const two = read("Datum;Text;Soll;Haben\n01.03.2027;a;5,00;\n02.03.2027;b;;7,00");
    expect(two.lines.map((l) => l.amount)).toEqual([-500, 700]);
    const sign = read("Datum;Betrag;Soll/Haben\n01.03.2027;5,00;S\n02.03.2027;7,00;H");
    expect(sign.lines.map((l) => l.amount)).toEqual([-500, 700]);
  });

  it("guesses columns without names, and lets people say what they hold", () => {
    const text = "01.03.2027;Markt am Platz;Einkauf Samstag;-5,00\n02.03.2027;Werk;Lohn März;7,00";
    const file = read(text);
    expect(file.table?.head).toBe("columns:4");
    expect(file.table?.columns.map((c) => c.role)).toEqual(["date", "payee", "note", "amount"]);
    const given = read(text, ["date", "note", "payee", "amount"]);
    expect(given.lines[0]).toMatchObject({ payee: "Einkauf Samstag", note: "Markt am Platz" });
    expect(read(text, ["date", "note", "payee", "ignore"]).lines).toEqual([]);
  });

  it("tells which rows it could not read", () => {
    const file = read("Datum;Name;Betrag\n01.03.2027;Markt;-5,00\n02.03.2027;Kiosk;fünf\n;;-5,00");
    expect(file.lines).toHaveLength(1);
    expect(file.unread).toEqual(["02.03.2027 · Kiosk · fünf"]);
  });

  it("refuses what is no file of a bank, and one about two accounts", () => {
    expect(refusal(() => read("Hello"))).toBe("file-unknown");
    expect(refusal(() => read("a;b\nc;d"))).toBe("file-unknown");
    expect(refusal(() => read("PK\u0003\u0004"))).toBe("file-zip");
    const two = "Auftragskonto;Buchungstag;Betrag\nA1;01.03.2027;1,00\nA2;01.03.2027;1,00";
    expect(refusal(() => read(two))).toBe("file-accounts");
  });
});

describe("CAMT.053 files", () => {
  const camt = (entries: string) => `<?xml version="1.0" encoding="UTF-8"?>
<c:Document xmlns:c="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><c:BkToCstmrStmt>
<c:Stmt><c:Acct><c:Id><c:IBAN>DE02120300000000202051</c:IBAN></c:Id></c:Acct>
<c:Bal><c:Tp><c:CdOrPrtry><c:Cd>PRCD</c:Cd></c:CdOrPrtry></c:Tp><c:Amt Ccy="EUR">1.00</c:Amt>
<c:CdtDbtInd>CRDT</c:CdtDbtInd><c:Dt><c:Dt>2027-03-01</c:Dt></c:Dt></c:Bal>
<c:Bal><c:Tp><c:CdOrPrtry><c:Cd>CLBD</c:Cd></c:CdOrPrtry></c:Tp><c:Amt Ccy="EUR">20.5</c:Amt>
<c:CdtDbtInd>DBIT</c:CdtDbtInd><c:Dt><c:Dt>2027-03-02</c:Dt></c:Dt></c:Bal>
${entries}</c:Stmt></c:BkToCstmrStmt></c:Document>`;
  const entry = (amount: string, side: string, more = "", details = "") =>
    `<c:Ntry><c:Amt Ccy="EUR">${amount}</c:Amt><c:CdtDbtInd>${side}</c:CdtDbtInd>${more}
<c:BookgDt><c:Dt>2027-03-02</c:Dt></c:BookgDt><c:AcctSvcrRef>R1</c:AcctSvcrRef>
<c:NtryDtls><c:TxDtls><c:RltdPties><c:Dbtr><c:Pty><c:Nm>Lea</c:Nm></c:Pty></c:Dbtr>
<c:Cdtr><c:Nm>Obst &amp; Co</c:Nm></c:Cdtr></c:RltdPties>${details}</c:TxDtls></c:NtryDtls>
<c:AddtlNtryInf>Lastschrift</c:AddtlNtryInf></c:Ntry>`;

  it("reads names, purpose and the closing balance", () => {
    const file = read(
      camt(
        entry("12.30", "DBIT", "", "<c:RmtInf><c:Ustrd>Äpfel</c:Ustrd></c:RmtInf>") +
          entry("5.00", "CRDT", "<c:Sts><c:Cd>PDNG</c:Cd></c:Sts>") +
          // A payment that came back is still about the shop.
          entry("12.30", "CRDT", "<c:RvslInd>true</c:RvslInd><c:Sts><c:Cd>BOOK</c:Cd></c:Sts>"),
      ),
    );
    expect(file.lines).toEqual([
      { date: "2027-03-02", amount: -1230, payee: "Obst & Co", note: "Äpfel", ref: "R1" },
      { date: "2027-03-02", amount: 1230, payee: "Obst & Co", note: "Lastschrift", ref: "R1" },
    ]);
    expect(file).toMatchObject({
      account: "DE02120300000000202051",
      balance: { date: "2027-03-02", amount: -2050 },
      pending: 1,
    });
  });

  it("refuses broken XML and other documents", () => {
    expect(refusal(() => read("<a><b></a>"))).toBe("file-broken");
    expect(refusal(() => read('<!DOCTYPE a [<!ENTITY b "c">]><a/>'))).toBe("file-broken");
    expect(refusal(() => read("<html></html>"))).toBe("file-unknown");
  });
});

describe("MT940 files", () => {
  const mt940 = [
    ":20:STARTUMS",
    ":25:12030000/202051",
    ":28C:0",
    ":60F:C261230EUR100,00",
    ":61:2612301230D12,5NDDTNONREF//ABC",
    ":86:105?00LASTSCHRIFT?20EREF+77?21SVWZ+Miete Dezember W?22ohnung 3ABWA+Haus GmbH",
    "?30TESTDEFF?31DE00?32Hausverwaltung ?33Muster",
    ":61:2701020102CR200,NTRFNONREF",
    ":86:166?00GUTSCHRIFT?20Danke?32Tom",
    ":61:2612310102RC1,00NRTINONREF",
    ":86:Free words",
    ":62F:C270102EUR286,50",
    "-",
  ].join("\r\n");

  it("reads the numbered pieces, days over new year and returned payments", () => {
    const file = read(mt940);
    expect(file.lines).toEqual(
      [
        ...[["2026-12-30", -1250, "Hausverwaltung Muster", "Miete Dezember Wohnung 3", "ABC"]],
        ...[["2027-01-02", 20_000, "Tom", "Danke", ""]],
        ...[["2027-01-02", -100, "", "Free words", ""]],
      ].map(([date, amount, payee, note, ref]) => ({ date, amount, payee, note, ref })),
    );
    expect(file).toMatchObject({
      account: "12030000202051",
      balance: { date: "2027-01-02", amount: 28_650 },
      unread: [],
    });
  });
});
