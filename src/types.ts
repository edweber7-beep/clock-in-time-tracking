export type SkuData = {
  vendors: string[];
  depts: string[];
  rows: (string | number)[][];
};

export type Vendor = {
  name: string;
  skus: number;
  units: number;
  cost: number;
  retail: number;
  pts: number;
  s6: number;
  s4: number;
  s3: number;
  s2: number;
  s1: number;
  cshare: number;
  ushare: number;
  bshare: number;
  allocCost: number;
  allocBlend: number;
  allocCost25: number;
  allocBlend25: number;
};

export type Sku = {
  sku: string;
  desc: string;
  dept: string;
  vendor: string;
  mult: number;
  qty: number;
  uc: number;
  retail: number;
  cost: number;
  retVal: number;
  ppu: number;
  maxPts: number;
  last: string;
  net12: number;
};

export type LeaderboardRow = {
  rank: string | number;
  salesperson: string;
  store: string;
  closeoutSales: number;
  cl6Pts: number;
  cl4Pts: number;
  cl3Pts: number;
  cl2Pts: number;
  cl1Pts: number;
  totalPoints: number;
  raffleTickets: number;
  prizeSlot: string;
};

export type LeaderboardData = {
  status: string;
  lastUpdated: string;
  note: string;
  tier1Sales: number;
  tier1Target: number;
  tier2Sales: number;
  tier2Target: number;
  rows: LeaderboardRow[];
};
