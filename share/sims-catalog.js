/**
 * GGieSimulations — Shared Simulations & Categories Catalog
 * Pure Vanilla ES Module (zero-build) used by Master Hub (index.html),
 * Dual-Mode Sidebar (aurora-sidebar.js), and scripts/sync-standalone.mjs.
 */

export const QUIZ_HUB_URL = 'https://golftaweerak.github.io/Physics-and-EarthScience-Quiz/';
export const SIM_HUB_URL = 'https://golftaweerak.github.io/Physics-and-EarthScience-Quiz/simulations.html';

export function resolveSimHubUrl({
  isHubContext = false,
  locationLike = (typeof window !== 'undefined' ? window.location : null)
} = {}) {
  if (isHubContext) return '../../index.html';
  const pathname = locationLike?.pathname || '';
  if (/\/GGieSimulations(?:\/|$)/i.test(pathname)) return '../../index.html';
  return SIM_HUB_URL;
}

export const SIM_CATEGORIES = [
  {
    id: 'physics',
    nameTh: 'ฟิสิกส์',
    nameEn: 'Physics',
    theme: 'midnight',
    accentLight: '#4f46e5',
    accentDark: '#a5b4fc',
    scopeTh: 'กลศาสตร์ คลื่น แสง ไฟฟ้า แม่เหล็ก และฟิสิกส์ยุคใหม่',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2"></circle><ellipse cx="12" cy="12" rx="9" ry="3.8"></ellipse><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)"></ellipse><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(120 12 12)"></ellipse></svg>'
  },
  {
    id: 'astronomy',
    nameTh: 'ดาราศาสตร์',
    nameEn: 'Astronomy',
    theme: 'ocean',
    accentLight: '#0284c7',
    accentDark: '#7dd3fc',
    scopeTh: 'ทรงกลมท้องฟ้า แผนที่ดาว ระบบสุริยะ ฟิสิกส์ดาวฤกษ์ และเอกภพ',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 3a9 9 0 0 0 0 18"></path><path d="M3 12h18"></path></svg>'
  },
  {
    id: 'geology',
    nameTh: 'ธรณีวิทยา',
    nameEn: 'Geology',
    theme: 'sunset',
    accentLight: '#ea580c',
    accentDark: '#fdba74',
    scopeTh: 'แผ่นธรณีภาค รอยเลื่อน คลื่นไหวสะเทือน แร่และหิน ลำดับชั้นหินและธรณีกาล กระบวนการผิวดิน น้ำบาดาล และธรณีพิบัติภัย',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 20 7-13 4 7 3-4 4 10Z"></path><path d="M7.8 11.2 10 13l2.2-1.8"></path></svg>'
  },
  {
    id: 'meteorology',
    nameTh: 'อุตุนิยมวิทยา',
    nameEn: 'Meteorology',
    theme: 'forest',
    accentLight: '#059669',
    accentDark: '#6ee7b7',
    scopeTh: 'บรรยากาศ แรงคอริออลิส แนวปะทะอากาศ เมฆและพายุ',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19a4.5 4.5 0 0 0 .5-8.97A6 6 0 0 0 6.3 9.2 4 4 0 0 0 7 19Z"></path><path d="M9 13h6"></path></svg>'
  }
];

export const SIM_CATALOG = [
  {
    id: 'simple-machines',
    slug: 'simple-machines',
    category: 'physics',
    titleTh: 'เครื่องกลอย่างง่าย',
    shortTitleTh: 'เครื่องกลอย่างง่าย',
    titleEn: 'Simple Machines 3D Lab',
    descriptionTh: 'จำลองคาน 3 อันดับ ระบบรอกเดี่ยวและรอกพวง พื้นเอียง ลิ่ม ล้อและเพลา และสกรูแม่แรงพร้อม TikZ Diagram, FBD และโหมดเทียบคู่',
    topics: ['คาน & โมเมนต์', 'รอกพวง 2–4 เส้น', 'พื้นเอียง & ลิ่ม', 'ล้อเพลา & สกรูแม่แรง'],
    hubPath: 'physics/simple-machines/',
    standaloneUrl: 'https://golftaweerak.github.io/simple-machines/',
    standaloneFolder: '../simple-machines',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.5"></circle><path d="M4 17 20 7"></path><path d="m12 12-4 7h8z"></path></svg>'
  },
  {
    id: 'momentum-collisions',
    slug: 'momentum-collisions',
    category: 'physics',
    titleTh: 'โมเมนตัมและการชน',
    shortTitleTh: 'โมเมนตัม & การชน',
    titleEn: 'Momentum & Collisions 3D Lab',
    descriptionTh: 'จำลองแรงดล โซนยุบตัว รางลมแอร์แทร็ก การดีดตัวแยกส่วน ชน 2 มิติมุมฉาก เปลลูกตุ้มนิวตันโครเมียม และลูกตุ้มขีปนศาสตร์',
    topics: ['แรงดล & โซนยุบตัว', 'การชน 1D & ระเบิด', 'ชน 2D & เปลนิวตัน', 'ลูกตุ้มขีปนศาสตร์'],
    hubPath: 'physics/momentum-collisions/',
    standaloneUrl: 'https://golftaweerak.github.io/momentum-collisions/',
    standaloneFolder: '../momentum-collisions',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4"></circle><circle cx="17" cy="12" r="3"></circle><path d="M12 12h2"></path><path d="M4 18h16"></path></svg>'
  },
  {
    id: 'work-and-energy',
    slug: 'work-and-energy',
    category: 'physics',
    titleTh: 'งานและพลังงาน',
    shortTitleTh: 'งาน & พลังงาน',
    titleEn: 'Work & Energy 3D Lab',
    descriptionTh: 'จำลองงานจากแรงทำมุม พื้นที่ใต้กราฟ F(x) สปริงและพื้นเอียงฝืด รางโค้งห่วงตีลังกา 2.5R และมอเตอร์กว้านพร้อม TikZ Diagram และ FBD',
    topics: ['งาน & กราฟ F-x', 'สปริง & พื้นเอียง', 'ห่วงตีลังกา 2.5R', 'กำลัง & มอเตอร์กว้าน'],
    hubPath: 'physics/work-and-energy/',
    standaloneUrl: 'https://golftaweerak.github.io/work-and-energy/',
    standaloneFolder: '../work-and-energy',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8c4 0 4 10 9 10"></path><circle cx="14" cy="12" r="5"></circle><path d="M12 18h9"></path></svg>'
  },
  {
    id: 'mechanical-equilibrium',
    slug: 'mechanical-equilibrium',
    category: 'physics',
    titleTh: 'สมดุลกล',
    shortTitleTh: 'สมดุลกล',
    titleEn: 'Mechanical Equilibrium 3D Lab',
    descriptionTh: 'จำลองสมดุลแรงพบกันและทฤษฎีบทลามี คานติดบานพับยึดลวดสลิง ฐานรองรับ 2 จุด บันไดพิงกำแพง และเกณฑ์ไถล vs ล้มคว่ำพร้อม TikZ Diagram และ FBD',
    topics: ['แรงพบกัน & ลามี', 'คานยึดลวด & โมเมนต์', 'บันไดพิงกำแพง', 'ไถล vs ล้มคว่ำ'],
    hubPath: 'physics/mechanical-equilibrium/',
    standaloneUrl: 'https://golftaweerak.github.io/mechanical-equilibrium/',
    standaloneFolder: '../mechanical-equilibrium',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16"></path><path d="m7 6 5 10 5-10"></path><circle cx="12" cy="17" r="2.5"></circle></svg>'
  },
  {
    id: 'planisphere',
    slug: 'planisphere',
    category: 'astronomy',
    titleTh: 'แผนที่ดาวหมุนจำลอง (15°N)',
    shortTitleTh: 'แผนที่ดาวหมุน',
    titleEn: 'Interactive Planisphere',
    descriptionTh: 'ฝึกตั้งวัน-เวลาค้นหากลุ่มดาว ระบบพิกัดขอบฟ้า โหมดไฟฉายสีแดงดูดาวภาคสนาม และโจทย์ฝึกหมุนแผ่นดาว',
    topics: ['แผนที่ดาว 15°N', 'พิกัดขอบฟ้า', 'โหมดไฟฉายแดง', 'แบบฝึกหัด'],
    hubPath: 'astronomy/planisphere/',
    standaloneUrl: 'https://golftaweerak.github.io/planisphere/',
    standaloneFolder: 'planisphere',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon></svg>'
  },
  {
    id: 'spherical',
    slug: 'spherical-astronomy',
    category: 'astronomy',
    titleTh: 'ทรงกลมท้องฟ้า',
    shortTitleTh: 'ทรงกลมท้องฟ้า',
    titleEn: 'Spherical Astronomy 3D',
    descriptionTh: 'จำลองทรงกลมท้องฟ้าเต็มลูกและโดมขอบฟ้า เปรียบเทียบระบบพิกัดศูนย์สูตร-ขอบฟ้า แผนที่ดาว 2 มิติ และสามเหลี่ยมทรงกลม P–Z–X',
    topics: ['พิกัดศูนย์สูตร–ขอบฟ้า', 'โดมขอบฟ้า', 'แผนที่ดาว 2 มิติ', 'P–Z–X'],
    hubPath: 'astronomy/spherical-astronomy/',
    standaloneUrl: 'https://golftaweerak.github.io/SphericalAstronomy/',
    standaloneFolder: 'spherical_astronomy',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)"></ellipse><path d="M12 3v18"></path></svg>'
  },
  {
    id: 'stellar',
    slug: 'stellar-properties',
    category: 'astronomy',
    titleTh: 'สมบัติของดาวฤกษ์ & แผนภาพ H–R',
    shortTitleTh: 'สมบัติของดาวฤกษ์',
    titleEn: 'Stellar Properties Lab',
    descriptionTh: 'สำรวจความสัมพันธ์ของอุณหภูมิยังผล รัศมี กำลังส่องสว่าง กฎการแผ่รังสีของพลังค์ ดาวคู่ และโชติมาตรตามมาตรฐาน IAU 2015',
    topics: ['แผนภาพ H–R', 'สเปกตรัมพลังค์', 'ดาวคู่', 'ระยะทาง & โชติมาตร'],
    hubPath: 'astronomy/stellar-properties/',
    standaloneUrl: 'https://golftaweerak.github.io/stellar-properties/',
    standaloneFolder: 'stellar-properties',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"></circle><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M19.07 4.93l-1.77 1.77M6.7 17.3l-1.77 1.77"></path></svg>'
  },
  {
    id: 'lunar-phases',
    slug: 'lunar-phases',
    category: 'astronomy',
    titleTh: 'ดิถีดวงจันทร์และอุปราคา',
    shortTitleTh: 'ดิถี & อุปราคา',
    titleEn: 'Lunar Phases & Eclipses Lab',
    descriptionTh: 'จำลองวงโคจรดวงจันทร์ ข้างขึ้น–ข้างแรมไทย สุริยุปราคา จันทรุปราคา ระนาบโหนด 5.1° และท้องฟ้าผู้สังเกตบนโลก',
    topics: ['ข้างขึ้น–ข้างแรมไทย', 'สุริยุปราคา & จันทรุปราคา', 'ระนาบโหนด 5.1°', 'Tidal Locking'],
    hubPath: 'astronomy/lunar-phases/',
    standaloneUrl: 'https://golftaweerak.github.io/lunar-phases/',
    standaloneFolder: '../lunar-phases',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-24 12 12)" opacity="0.5"></ellipse></svg>'
  },
  {
    id: 'planetary-motion',
    slug: 'planetary-motion',
    category: 'astronomy',
    titleTh: 'วงโคจรดาวเคราะห์ ฤดูกาล และระบบเวลา',
    shortTitleTh: 'วงโคจรดาวเคราะห์',
    titleEn: 'Planetary Motion, Seasons & Time Lab',
    descriptionTh: 'จำลองแกนโลกขนาน 23.44° ฤดูกาล วันสุริยคติ–ดาราคติ การส่ายแกนโลก 25,772 ปี มุมห่างดาวเคราะห์ การเคลื่อนที่ถอยหลังปรากฏ กฎเคปเลอร์ 3 ข้อ และวงโคจรถ่ายโอนโฮมันน์',
    topics: ['แกนขนาน & ฤดูกาล', 'เวลา & ส่ายแกนโลก', 'มุมห่าง & ถอยหลังปรากฏ', 'เคปเลอร์ & โฮมันน์'],
    hubPath: 'astronomy/planetary-motion/',
    standaloneUrl: 'https://golftaweerak.github.io/planetary-motion/',
    standaloneFolder: 'planetary-motion',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5"></circle><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-18 12 12)"></ellipse><circle cx="20" cy="9" r="1.4" fill="currentColor"></circle></svg>'
  },
  {
    id: 'celestial-mechanics',
    slug: 'celestial-mechanics',
    category: 'astronomy',
    titleTh: 'กลศาสตร์ท้องฟ้าและพลศาสตร์วงโคจร',
    shortTitleTh: 'กลศาสตร์ท้องฟ้า',
    titleEn: 'Celestial Mechanics & Orbital Dynamics Lab',
    descriptionTh: 'จำลองภาคตัดกรวย ความเร็วหลุดพ้น หลุมศักย์ยังผล ระบบสองมวล องค์ประกอบวงโคจร 6 ตัว จุดลากรองจ์ ขีดจำกัดโรช ดาวเทียมค้างฟ้า และการเหวี่ยงตัวด้วยความโน้มถ่วง',
    topics: ['ภาคตัดกรวย & วิเรียล', 'สองมวล & องค์ประกอบ 6 ตัว', 'ลากรองจ์ L1–L5 & โรช', 'GEO & เหวี่ยงตัว'],
    hubPath: 'astronomy/celestial-mechanics/',
    standaloneUrl: 'https://golftaweerak.github.io/celestial-mechanics/',
    standaloneFolder: 'celestial-mechanics',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-22 12 12)"></ellipse><ellipse cx="12" cy="12" rx="7" ry="3.2" transform="rotate(34 12 12)"></ellipse></svg>'
  },
  {
    id: 'galaxies-cosmology',
    slug: 'galaxies-cosmology',
    category: 'astronomy',
    titleTh: 'กาแล็กซีและเอกภพวิทยา',
    shortTitleTh: 'เอกภพวิทยา',
    titleEn: 'Galaxies & Cosmology Lab',
    descriptionTh: 'จำลองแผนภาพส้อมเสียงฮับเบิล ทางช้างเผือก SBbc กลดสสารมืด (Halo) การขยายตัวไร้ศูนย์กลาง กฎฮับเบิล–เลอแมทร์ เส้นเวลาบิกแบง แผนที่ CMB ความโค้งอวกาศ และสมการฟรีดแมนน์ ΛCDM',
    topics: ['ส้อมเสียงฮับเบิล & สสารมืด', 'กฎฮับเบิล & เลื่อนทางแดง', 'เส้นเวลา & CMB', 'ความโค้ง & ฟรีดแมนน์'],
    hubPath: 'astronomy/galaxies-cosmology/',
    standaloneUrl: 'https://golftaweerak.github.io/galaxies-cosmology/',
    standaloneFolder: 'galaxies-cosmology',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor"></circle><path d="M12 12c2.8-1 4.8-3.2 5.4-6.4"></path><path d="M12 12c-2.8 1-4.8 3.2-5.4 6.4"></path><path d="M12 12c1 2.8 3.2 4.8 6.4 5.4"></path><path d="M12 12c-1-2.8-3.2-4.8-6.4-5.4"></path></svg>'
  },
  {
    id: 'plate-tectonics',
    slug: 'plate-tectonics',
    category: 'geology',
    titleTh: 'ธรณีแปรสัณฐานและคลื่นไหวสะเทือน',
    shortTitleTh: 'ธรณีแปรสัณฐาน',
    titleEn: 'Plate Tectonics & Seismic Waves Lab',
    descriptionTh: 'จำลองโครงสร้างโลกตามองค์ประกอบเคมีและสมบัติเชิงกล สมดุลไอโซสตาซีแอร์รี การพาความร้อน สันเขากลางสมุทรและแถบแม่เหล็ก เขตมุดตัว รอยเลื่อนและสึนามิ การหาตำแหน่งสามสถานี และเขตอับคลื่น P–S',
    topics: ['โครงสร้างโลก & ไอโซสตาซี', 'สันเขา & เขตมุดตัว', 'รอยเลื่อน & สึนามิ', 'คลื่น P–S & เขตอับคลื่น'],
    hubPath: 'geology/plate-tectonics/',
    standaloneUrl: 'https://golftaweerak.github.io/plate-tectonics/',
    standaloneFolder: 'plate-tectonics',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l4-8 3 5 3-9 3 7 5-3"></path><path d="M3 21h18"></path></svg>'
  },
  {
    id: 'rocks-and-minerals',
    slug: 'rocks-and-minerals',
    category: 'geology',
    titleTh: 'แร่ ภูเขาไฟ และวัฏจักรหิน',
    shortTitleTh: 'แร่และวัฏจักรหิน',
    titleEn: 'Rocks, Minerals & Volcanism Lab',
    descriptionTh: 'จำลองระบบผลึก 6 ระบบ โครงสร้างซิลิเกต SiO₄⁴⁻ มาตราความแข็งโมส์และสีผงแร่ อนุกรมปฏิกิริยาของโบเวน เนื้อหินอัคนี ความหนืดแมกมาและภูเขาไฟ 3 ชนิด หินอัคนีแทรกซอน การคัดขนาดและอัดแน่นตะกอน การแปรสภาพ P–T และวัฏจักรหิน',
    topics: ['ระบบผลึก & ซิลิเกต', 'ความแข็งโมส์ & โบเวน', 'ภูเขาไฟ & พลูตอน', 'หินตะกอน แปร & วัฏจักรหิน'],
    hubPath: 'geology/rocks-and-minerals/',
    standaloneUrl: 'https://golftaweerak.github.io/rocks-and-minerals/',
    standaloneFolder: 'rocks-and-minerals',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 19 9 8 13 3 17 8 18 19 12 22"></polygon><polyline points="9 8 13 13 17 8"></polyline></svg>'
  },
  {
    id: 'stratigraphy-geologic-time',
    slug: 'stratigraphy-geologic-time',
    category: 'geology',
    titleTh: 'ลำดับชั้นหิน ซากดึกดำบรรพ์ และธรณีกาล',
    shortTitleTh: 'ลำดับชั้นหินและธรณีกาล',
    titleEn: 'Stratigraphy, Paleontology & Geologic Time Lab',
    descriptionTh: 'จำลองกฎลำดับชั้นหินและการตัดขวาง รอยชั้นไม่ต่อเนื่อง 3 รูปแบบ ซากดึกดำบรรพ์ดัชนีและการเทียบสัมพันธ์ กฎของวอลเทอร์ ครึ่งชีวิตกัมมันตรังสี การคั่นอายุและเส้นไอโซครอน ชั้นหินคดโค้ง และเกลียวธรณีกาล 4,540 ล้านปี',
    topics: ['ลำดับชั้นหิน & รอยชั้นไม่ต่อเนื่อง', 'ฟอสซิลดัชนี & กฎวอลเทอร์', 'ครึ่งชีวิต & เส้นไอโซครอน', 'ชั้นหินคดโค้ง & ธรณีกาล'],
    hubPath: 'geology/stratigraphy-geologic-time/',
    standaloneUrl: 'https://golftaweerak.github.io/stratigraphy-geologic-time/',
    standaloneFolder: 'stratigraphy-geologic-time',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18c4-1 8 1 12 0s4-1 6 0"></path><path d="M3 13c4-1 8 1 12 0s4-1 6 0"></path><path d="M3 8c4-1 8 1 12 0s4-1 6 0"></path><circle cx="12" cy="13" r="1.8"></circle></svg>'
  },
  {
    id: 'surface-processes-groundwater',
    slug: 'surface-processes-groundwater',
    category: 'geology',
    titleTh: 'กระบวนการผิวดิน น้ำบาดาล และธรณีพิบัติภัย',
    shortTitleTh: 'กระบวนการผิวดิน & น้ำบาดาล',
    titleEn: 'Surface Processes, Groundwater & Geohazards Lab',
    descriptionTh: 'จำลองการผุพังตามภูมิอากาศ ชั้นหน้าตัดดิน O–A–E–B–C–R แม่น้ำโค้งตวัดและทะเลสาบรูปแอก กระแสน้ำเลียบชายฝั่งและรอดักทราย กฎของดาร์ซีและบ่อน้ำพุบาดาล กรวยน้ำลดและน้ำเค็มรุก ถ้ำหินปูนและหลุมยุบ และเสถียรภาพลาดเขา',
    topics: ['การผุพัง & ชั้นดิน O–R', 'ทางน้ำโค้งตวัด & ชายฝั่ง', 'ดาร์ซี & น้ำเค็มรุก', 'คาร์สต์ หลุมยุบ & ดินถล่ม'],
    hubPath: 'geology/surface-processes-groundwater/',
    standaloneUrl: 'https://golftaweerak.github.io/surface-processes-groundwater/',
    standaloneFolder: 'surface-processes-groundwater',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 16c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0"></path><path d="M2 20c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0"></path><path d="M4 11l5-6 4 4 3-3 4 5"></path></svg>'
  },
  {
    id: 'atmospheric-circulation',
    slug: 'atmospheric-circulation',
    category: 'meteorology',
    titleTh: 'การหมุนเวียนอากาศและกระแสน้ำ',
    shortTitleTh: 'การหมุนเวียนอากาศ',
    titleEn: 'Atmospheric Circulation & Ocean Currents',
    descriptionTh: 'สำรวจรังสีดวงอาทิตย์ เขตภูมิอากาศเคิปเปน แรงเกิดลม 4 แรง การหมุนเวียนอากาศ 3 เซลล์ กระแสน้ำมหาสมุทร และปรากฏการณ์เอลนีโญ–ลานีญา',
    topics: ['รังสี & อัลบีโด', 'ความกดอากาศ & ลม', '3 เซลล์ & ITCZ', 'กระแสน้ำ & ENSO'],
    hubPath: 'meteorology/atmospheric-circulation/',
    standaloneUrl: 'https://golftaweerak.github.io/atmospheric-circulation/',
    standaloneFolder: 'atmospheric-circulation',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M4.5 9.5c3-.8 5.5 1.8 8.5 1s4.5-2 6.5-1.2"></path><path d="M4.8 14.5c2.8 1 5.2-1.8 8.2-1s4.2 1.8 6.2.8"></path></svg>'
  },
  {
    id: 'climate-change-energy',
    slug: 'climate-change-energy',
    category: 'meteorology',
    titleTh: 'สมดุลพลังงานและการเปลี่ยนแปลงภูมิอากาศ',
    shortTitleTh: 'สมดุลพลังงานโลก',
    titleEn: 'Earth Energy Budget & Climate Change',
    descriptionTh: 'สำรวจงบประมาณพลังงานโลก 100 หน่วย ปรากฏการณ์เรือนกระจก วัฏจักรมิลานโควิตช์ ภูเขาไฟระเบิด วงจรป้อนกลับภูมิอากาศ และฉากทัศน์ระดับน้ำทะเล',
    topics: ['งบประมาณพลังงาน 100 หน่วย', 'วัฏจักรมิลานโควิตช์', 'วงจรป้อนกลับภูมิอากาศ', 'ฉากทัศน์ SSP & ระดับน้ำ'],
    hubPath: 'meteorology/climate-change-energy/',
    standaloneUrl: 'https://golftaweerak.github.io/climate-change-energy/',
    standaloneFolder: 'climate-change-energy',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M7 15a5 5 0 0 1 10 0"></path><path d="M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1"></path><path d="M8 18h8"></path></svg>'
  },
  {
    id: 'meteorological-info',
    slug: 'meteorological-info',
    category: 'meteorology',
    titleTh: 'ข้อมูลสารสนเทศทางอุตุนิยมวิทยาและแผนที่อากาศ',
    shortTitleTh: 'สารสนเทศอุตุนิยมวิทยา',
    titleEn: 'Meteorological Information & Synoptic Weather Maps',
    descriptionTh: 'สำรวจเรดาร์ตรวจอากาศ dBZ ภาพดาวเทียม VIS/IR/WV สัญลักษณ์สถานีตรวจอากาศ WMO การลากเส้นไอโซบาร์ แนวปะทะอากาศ และแผนที่อากาศผิวพื้น',
    topics: ['เรดาร์ dBZ & ดาวเทียม', 'สถานีตรวจอากาศ WMO', 'มวลอากาศ & แนวปะทะ', 'แผนที่อากาศ & พายุ'],
    hubPath: 'meteorology/meteorological-info/',
    standaloneUrl: 'https://golftaweerak.github.io/meteorological-info/',
    standaloneFolder: 'meteorological-info',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="4.5"></circle><path d="M12 12 18.4 5.6"></path><circle cx="12" cy="12" r="1"></circle></svg>'
  },
  {
    id: 'atmospheric-stability-clouds',
    slug: 'atmospheric-stability-clouds',
    category: 'meteorology',
    titleTh: 'ความชื้น เสถียรภาพอากาศ เมฆ และพายุฝนฟ้าคะนอง',
    shortTitleTh: 'เสถียรภาพอากาศ & เมฆ',
    titleEn: 'Atmospheric Stability, Clouds & Severe Storms',
    descriptionTh: 'สำรวจความชื้นสัมพัทธ์ จุดน้ำค้าง การยกตัวแบบอะเดียแบติก (DALR/SALR) เสถียรภาพอากาศ 4 สภาวะ (CAPE/CIN) ชั้นอุณหภูมิผกผันกับฝุ่น PM2.5 เมฆ 10 สกุล และพายุฝนฟ้าคะนอง',
    topics: ['ความชื้น & DALR/SALR', 'เสถียรภาพ & PM2.5', 'เมฆ 10 สกุล & เบอร์เจอรอง', 'พายุ 3 ระยะ & ทอร์นาโด'],
    hubPath: 'meteorology/atmospheric-stability-clouds/',
    standaloneUrl: 'https://golftaweerak.github.io/atmospheric-stability-clouds/',
    standaloneFolder: 'atmospheric-stability-clouds',
    status: 'live',
    iconSvg:
      '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 16a4 4 0 0 0 .4-7.98A5.5 5.5 0 0 0 7.2 6.8 3.5 3.5 0 0 0 6.5 14"></path><path d="M11 12l-2 5h4l-2 5"></path></svg>'
  }
];

export function getCategoryById(id) {
  return SIM_CATEGORIES.find((cat) => cat.id === id) || null;
}

export function getSimsByCategory(categoryId, { liveOnly = false } = {}) {
  return SIM_CATALOG.filter((sim) => {
    if (categoryId && categoryId !== 'all' && sim.category !== categoryId) return false;
    if (liveOnly && sim.status !== 'live') return false;
    return true;
  });
}

export function findSimByKey(key) {
  if (!key) return null;
  return SIM_CATALOG.find((sim) => sim.id === key || sim.slug === key) || null;
}
