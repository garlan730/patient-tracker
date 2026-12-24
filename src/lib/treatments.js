// Treatments offered in the booking form, in the clinic's own words (SimplyBook services and the
// clinic's treatment list). `minutes` pre-fills the duration: the implant ones are what past
// bookings really took; everything else starts at 60 and staff can change it.
// Anything not listed can be typed in the form ("Lainnya").
export const TREATMENT_GROUPS = [
  {
    name: 'Tanam / implan',
    items: [
      { name: 'Konsultasi Implan', minutes: 60 },
      { name: 'Cetak & CBCT', minutes: 60 },
      { name: 'Pasang Implan (1 gigi)', minutes: 90 },
      { name: 'Pasang Implan (2–4 implan)', minutes: 150 },
      { name: 'Bone Graft + Implan (1 gigi)', minutes: 120 },
      { name: 'Bone Graft + Implan (2–4 implan)', minutes: 180 },
      { name: 'Sinus Lift', minutes: 150 },
      { name: 'All-On (per rahang)', minutes: 180 },
      { name: 'Kontrol Implan', minutes: 60 },
      { name: 'Pasang Healing Abutment', minutes: 60 },
      { name: 'Cetak Crown', minutes: 60 },
      { name: 'Pasang Crown', minutes: 60 },
    ],
  },
  {
    name: 'Gigi umum',
    items: [
      { name: 'Konsultasi Gigi', minutes: 60 },
      { name: 'Scaling', minutes: 60 },
      { name: 'Tambal Gigi', minutes: 60 },
      { name: 'Cabut Gigi', minutes: 60 },
      { name: 'Perawatan Saluran Akar', minutes: 60 },
      { name: 'Odontektomi (gigi bungsu)', minutes: 60 },
      { name: 'Lepas Jahitan', minutes: 60 },
    ],
  },
  {
    name: 'Ortodonti',
    items: [
      { name: 'Konsultasi Behel', minutes: 60 },
      { name: 'Pasang Behel', minutes: 60 },
      { name: 'Kontrol Behel', minutes: 60 },
      { name: 'Clear Aligner', minutes: 60 },
      { name: 'Retainer', minutes: 60 },
    ],
  },
  {
    name: 'Gigi tiruan',
    items: [
      { name: 'Konsultasi Gigi Tiruan', minutes: 60 },
      { name: 'Cetak Gigi Tiruan', minutes: 60 },
      { name: 'Gigit (Dimensi Vertikal)', minutes: 60 },
      { name: 'Try-in', minutes: 60 },
      { name: 'Insersi Gigi Tiruan', minutes: 60 },
      { name: 'Kontrol Gigi Tiruan', minutes: 60 },
    ],
  },
  {
    name: 'Poli umum',
    items: [
      { name: 'Pemeriksaan Dokter Umum', minutes: 60 },
      { name: 'Vaksinasi', minutes: 60 },
    ],
  },
];

const byName = new Map(TREATMENT_GROUPS.flatMap((g) => g.items).map((i) => [i.name, i]));
export const isListedTreatment = (name) => byName.has(name);
export const treatmentMinutes = (name) => byName.get(name)?.minutes;
