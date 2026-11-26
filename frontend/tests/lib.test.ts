import { describe, expect, it } from "vitest";
import { dayState, daysUntilIso, isoRangeFree, leadingBlanks, rangeFree, selectionDays, shiftYearMonth } from "../src/lib/calendar";
import { bookingDatesLocalized, dateRange, formatInt, formatKw, formatUZS, isoDateRange, monthYearLabel } from "../src/lib/format";

const A = { booked: [1, 7, 13, 14, 20, 27, 29], pending: [12] };

describe("kalendar", () => {
  it("1-dekabr 2026 seshanba: dushanba-birinchi setkada 1 ta bo'sh katak", () => expect(leadingBlanks()).toBe(1));
  it("kun holatlari", () => {
    expect([dayState(A, 7), dayState(A, 12), dayState(A, 8)]).toEqual(["booked", "pending", "free"]);
  });
  it("oraliq faqat hamma kun bo'sh bo'lsa to'g'ri", () => {
    expect(rangeFree(A, 8, 3)).toBe(true);        // 8, 9, 10
    expect(rangeFree(A, 11, 2)).toBe(false);      // 12 kutilmoqda
    expect(rangeFree(A, 5, 3)).toBe(false);       // 7 band
    expect(rangeFree(A, 15, 5)).toBe(true);       // 15..19
    expect(rangeFree(A, 19, 2)).toBe(false);      // 20 band
  });
  it("montaj kunlari ham bo'sh bo'lishi va oy ichida bo'lishi shart", () => {
    expect(rangeFree(A, 16, 2, 1)).toBe(true);    // 15, 16, 17
    expect(rangeFree(A, 15, 1, 2)).toBe(false);   // 13, 14 band
    expect(rangeFree(A, 1, 1, 0)).toBe(false);    // 1 band
    expect(rangeFree({ booked: [], pending: [] }, 1, 1, 1)).toBe(false);   // montaj oy boshidan oldinga chiqadi
    expect(rangeFree({ booked: [], pending: [] }, 31, 2)).toBe(false);     // oy oxiridan chiqadi
    expect(rangeFree({ booked: [], pending: [] }, 31, 1)).toBe(true);
  });
  it("tanlov kunlari (montaj va tadbir)", () => {
    expect(selectionDays(16, 2, 1)).toEqual({ setup: [15], event: [16, 17] });
    expect(selectionDays(null, 2, 1)).toEqual({ setup: [], event: [] });
  });
});

describe("formatlash", () => {
  it("pul va raqamlar bo'sh joy bilan", () => {
    expect(formatUZS(18_500_000)).toBe("18 500 000 so‘m");
    expect(formatInt(4055)).toBe("4 055");
    expect(formatKw(24)).toBe("24 kW");
    expect(formatKw(48.8)).toBe("48.8 kW");
    expect(dateRange(16, 1)).toBe("16-dekabr");
    expect(dateRange(16, 3)).toBe("16–18-dekabr");
    expect(monthYearLabel(2027, 2, "uz")).toBe("Fevral 2027");
    expect(isoDateRange("2027-02-15", 2, "uz")).toBe("15–16-fevral");
    expect(bookingDatesLocalized("2027-02-15", 2, "en")).toBe("Feb 15–16, 2027");
    expect(shiftYearMonth("2026-12", 1)).toBe("2027-01");
    expect(daysUntilIso("2026-12-05", "2026-11-26")).toBe(9);
    expect(isoRangeFree({ "2027-01-15": "free" }, "2027-01-15", 2, 1, "2026-11-26")).toBe(true);
  });
});
