export type DispatchStatus = "pending" | "approved" | "rejected" | "reassigned";
export type Decision = "approved" | "rejected";

export interface PartnerEntity { kind: "venue" | "hotel" | "addon"; id: string; name: string }
export interface PartnerMe { user_id: number; first_name: string; entities: PartnerEntity[] }

export interface PartnerDispatch {
  id: string;
  booking_id: string;
  booking_status: string;
  venue_name: string;
  vendor_type: string;
  vendor_name: string;
  payload_summary: string;
  amount: number;
  status: DispatchStatus;
  is_backup: boolean;
}

export interface DecisionResult { changed: boolean; message: string; dispatch: PartnerDispatch }
