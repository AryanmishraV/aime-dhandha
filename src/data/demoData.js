import { BUSINESS_TYPES } from '../engine/msmeRules';

export const DEMO_PRESETS = [
  {
    id: 'demo1-factory',
    badge: 'Demo 1 · Manufacturer',
    title: '60-Day Factory Trap (₹2L)',
    data: {
      customerName: 'Apex Industrial Corp',
      businessType: BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
      hasPreContractUdyam: true,
      hasWrittenAgreement: true,
      orderValue: 200000,
      expectedCost: 145000,
      creditDays: 60,
      advancePercent: 0,
      availableCash: '',
      buyerPastDueAmount: '',
      buyerAvgDelayDays: '',
      hasDetailedCosts: false,
    },
  },
  {
    id: 'demo2-wholesale',
    badge: 'Demo 2 · Wholesaler',
    title: 'Overdue Buyer Order (₹3.5L)',
    data: {
      customerName: 'Sri Murugan Traders',
      businessType: BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR,
      hasPreContractUdyam: false,
      hasWrittenAgreement: true,
      orderValue: 350000,
      expectedCost: 295000,
      creditDays: 45,
      advancePercent: 5,
      availableCash: 160000,
      buyerPastDueAmount: 145000,
      buyerAvgDelayDays: 22,
      hasDetailedCosts: true,
    },
  },
  {
    id: 'demo-safe',
    badge: 'Safe Deal',
    title: 'Healthy Advance Deal (₹1.5L)',
    data: {
      customerName: 'Kaveri Precision Tech',
      businessType: BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
      hasPreContractUdyam: true,
      hasWrittenAgreement: true,
      orderValue: 150000,
      expectedCost: 98000,
      creditDays: 30,
      advancePercent: 30,
      availableCash: 220000,
      buyerPastDueAmount: 0,
      buyerAvgDelayDays: 0,
      hasDetailedCosts: true,
    },
  },
];

export const INITIAL_WHOLESALE_BUYERS = [
  {
    id: 'b1',
    name: 'Sri Murugan Traders',
    city: 'Ambattur, Chennai',
    phone: '919840011223',
    invoiceCount: 3,
    totalOutstanding: 185000,
    overdueAmount: 145000,
    daysOverdue: 38,
    avgDelayDays: 22,
  },
  {
    id: 'b2',
    name: 'Kaveri Hardware Distributors',
    city: 'Coimbatore',
    phone: '919840022334',
    invoiceCount: 2,
    totalOutstanding: 120000,
    overdueAmount: 92000,
    daysOverdue: 26,
    avgDelayDays: 18,
  },
  {
    id: 'b3',
    name: 'Balaji Electricals & Spares',
    city: 'Guindy, Chennai',
    phone: '919840033445',
    invoiceCount: 2,
    totalOutstanding: 95000,
    overdueAmount: 60000,
    daysOverdue: 17,
    avgDelayDays: 14,
  },
  {
    id: 'b4',
    name: 'Metro Packaging Works',
    city: 'Tiruppur',
    phone: '919840044556',
    invoiceCount: 1,
    totalOutstanding: 64000,
    overdueAmount: 24000,
    daysOverdue: 9,
    avgDelayDays: 7,
  },
  {
    id: 'b5',
    name: 'Southern Agro Supplies',
    city: 'Madurai',
    phone: '919840055667',
    invoiceCount: 1,
    totalOutstanding: 52000,
    overdueAmount: 0,
    daysOverdue: 0,
    avgDelayDays: 2,
  },
];

export const SAMPLE_WHATSAPP_PO = `PURCHASE ORDER #PO-2026-418
From: Bharath Engineering Works Pvt Ltd
Item: 500x Precision Steel Brackets
Order Value: ₹2,40,000
Payment Terms: 60 days from delivery
Advance: 0%
Note: Please confirm dispatch schedule by tomorrow.`;

export const SAMPLE_LEDGER_CSV = `Buyer Name,City,Total Outstanding,Overdue Amount,Days Overdue,Avg Delay Days
Vignesh Auto Parts,Hosur,210000,165000,42,25
Lakshmi Textiles,Salem,135000,85000,21,15
Deccan Fasteners,Peenya,78000,0,0,3`;
