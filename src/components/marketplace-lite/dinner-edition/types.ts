import type { Listing } from "@/lib/marketplace/catalog";

export interface EditionMeta {
  city: string;
  dateDisplay: string;
  activePortionsCount: number;
}

export interface PartnerStoreRoster {
  id: string;
  name: string;
  district: string;
  category: string;
  pickupWindow: string;
  signatureBag: string;
  note: string;
}
