(function (root) {
  'use strict';

  const GLOSSARY_TERMS = {
    RA: {
      titleTh: 'RA (α) — ไรต์แอสเซนชัน',
      bodyTh: 'พิกัดแนวนอนในระบบศูนย์สูตรฟ้า วัดไปทางตะวันออกจากจุดวสันตวิษุวัตตามแนวเส้นศูนย์สูตรฟ้า หน่วยเป็นชั่วโมง นาที วินาที (0h–24h โดย 1h = 15°)'
    },
    Dec: {
      titleTh: 'Dec (δ) — เดคลิเนชัน',
      bodyTh: 'พิกัดแนวตั้งในระบบศูนย์สูตรฟ้า วัดมุมเหนือหรือใต้จากเส้นศูนย์สูตรฟ้า มีค่าตั้งแต่ −90° (ขั้วฟ้าใต้) ถึง +90° (ขั้วฟ้าเหนือ)'
    },
    HourAngle: {
      titleTh: 'Hour Angle (HA) — มุมชั่วโมง',
      bodyTh: 'มุมที่วัดจากเส้นเมอริเดียนท้องฟ้าไปทางตะวันตกจนถึงวงกลมชั่วโมงของดาว คำนวณได้จาก HA = LST − RA (ค่าเป็นลบแปลว่าดาวอยู่ฝั่งตะวันออกกำลังขึ้น)'
    },
    LST: {
      titleTh: 'LST — เวลาดาราคติท้องถิ่น',
      bodyTh: 'เวลาที่นับเทียบกับการหมุนของโลกต่อดาวฤกษ์ เท่ากับค่าไรต์แอสเซนชัน (RA) ของกลุ่มดาวที่กำลังพาดผ่านเส้นเมอริเดียนท้องฟ้าในขณะนั้น'
    },
    CelestialEquator: {
      titleTh: 'Celestial Equator — เส้นศูนย์สูตรฟ้า',
      bodyTh: 'วงกลมใหญ่ที่ขยายระนาบเส้นศูนย์สูตรโลกออกไปบนทรงกลมท้องฟ้า มีค่า δ = 0° และตัดขอบฟ้าที่ทิศตะวันออก (E) กับตะวันตก (W) แท้เสมอ'
    },
    Circumpolar: {
      titleTh: 'Circumpolar Star — ดาวรอบขั้ว (ไม่ตกดิน)',
      bodyTh: 'ดาวที่อยู่ใกล้ขั้วฟ้าจนเคลื่อนเป็นวงกลมเหนือขอบฟ้าตลอด 24 ชั่วโมง เกิดขึ้นเมื่ออยู่ในซีกฟ้าเดียวกับผู้สังเกต: ซีกโลกเหนือ δ > 90° − φ หรือ ซีกโลกใต้ δ < −(90° − |φ|)'
    }
  };

  function canUnlockMissionSolve(opts) {
    const o = opts || {};
    return Number(o.attempts) >= 1 || Boolean(o.hintViewed);
  }

  const api = {
    GLOSSARY_TERMS,
    canUnlockMissionSolve
  };

  root.SphericalGlossary = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
