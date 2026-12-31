/** What reading in a file of the bank answers. Server and page read the same words. */

export const FILE_FORMATS = ["csv", "camt", "mt940"] as const;
export type FileFormat = (typeof FILE_FORMATS)[number];

/** What a column of a CSV file holds. */
export const COLUMN_ROLES = [
  "ignore",
  "date",
  "amount",
  "out",
  "in",
  "sign",
  "payee",
  "payer",
  "recipient",
  "note",
  "balance",
  "state",
  "currency",
  "account",
] as const;
export type ColumnRole = (typeof COLUMN_ROLES)[number];

/** `add`: a new booking. `join`: becomes one with a booking typed in before. `leave`: stays out. */
export const LINE_CHOICES = ["add", "join", "leave"] as const;
export type LineChoice = (typeof LINE_CHOICES)[number];

export interface FileLine {
  /** Place in the file, from 0. */
  readonly nr: number;
  readonly date: string;
  readonly amount: number;
  readonly payee: string;
  readonly note: string;
  /** What happens with it. */
  readonly do: LineChoice;
  /** The booking it belongs to: already read in (`known`), or typed in before. */
  readonly match: {
    readonly id: string;
    readonly date: string;
    readonly payee: string;
    readonly known: boolean;
  } | null;
}

export interface FileColumn {
  readonly name: string;
  readonly sample: string;
  readonly role: ColumnRole;
}

export interface FilePreview {
  readonly format: FileFormat;
  /** The chosen account, or the one this file was read into last time; null when that is not known. */
  readonly account_id: string | null;
  /** The account that files with this account number went into before. */
  readonly usual_account_id: string | null;
  /** Only for CSV. */
  readonly columns: readonly FileColumn[] | null;
  readonly lines: readonly FileLine[];
  /** Lines that are no bookings of this account yet, and those that could not be read. */
  readonly skipped: {
    readonly pending: number;
    readonly currency: number;
    readonly unread: readonly string[];
  };
  /** The balance the file names, beside what the account holds that day once this is read in. */
  readonly balance: {
    readonly date: string;
    readonly file: number;
    readonly book: number;
    /** The account has no opening balance yet, so the difference can become it. */
    readonly opening: boolean;
  } | null;
  /** Changes when the book or the file does; reading in checks that it is still the same. */
  readonly state: string;
}
