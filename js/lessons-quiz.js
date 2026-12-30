(function (root) {
  'use strict';

  function createLessonsQuizController(deps) {
    const MathRender = root.SphericalMath || null;
    const {
      state,
      el,
      astro,
      catalogs,
      setConversionDirection,
      setTimeMode,
      setRefraction,
      markCustomLocation,
      syncEqInputsFromState,
      updateStarMetaUI,
      applySpherePreset,
      setSphereViewMode,
      enable3DConstellations,
      switchTab,
      renderOutputs
    } = deps;

    const {
      DEG2RAD,
      RAD2DEG,
      clamp,
      mod360,
      pad2,
      computeAngularSeparation,
      eqToHorizVector
    } = astro;

    const {
      BUILTIN_STARS,
      SKY_STARS,
      CONSTELLATIONS
    } = catalogs;

  const LESSONS_DATA = [
    {
      badge: 'บทที่ 1 • พื้นฐาน',
      title: 'ทรงกลมท้องฟ้า ขอบฟ้า จุดเหนือศีรษะ และเมอริเดียนท้องถิ่น',
      intro: 'ทรงกลมท้องฟ้า (Celestial Sphere) คือทรงกลมสมมติรัศมีอนันต์ที่มีผู้สังเกตเป็นศูนย์กลาง ใช้ระบุทิศทางเชิงมุมของวัตถุท้องฟ้าโดยไม่ต้องทราบรัศมีระยะทางจริง',
      points: [
        'ระนาบขอบฟ้า (Horizon, สีเขียว): แบ่งท้องฟ้าที่มองเห็นได้ ($\\mathrm{Alt} > 0^\\circ$) ออกจากซีกใต้พื้นดิน ($\\mathrm{Alt} < 0^\\circ$)',
        'จุดเหนือศีรษะ (Zenith, $Z$) มีมุมเงย $+90^\\circ$ และจุดใต้เท้า (Nadir, $\\mathrm{Na}$) มีมุมเงย $-90^\\circ$',
        'เส้นเมอริเดียนท้องถิ่น (Local Meridian): วงกลมใหญ่ที่ลากผ่านจุดทิศเหนือ ($N$) $\\rightarrow$ จุดเหนือศีรษะ ($Z$) $\\rightarrow$ จุดทิศใต้ ($S$) ซึ่งเป็นแนวที่ดาวจะไต่ขึ้นถึงมุมเงยสูงสุดของวัน (Upper Transit)',
        'พิกัดขอบฟ้าประกอบด้วย มุมทิศ (Azimuth, $\\mathrm{Az}$ วัดจาก $N=0^\\circ$ ไปทาง $E=90^\\circ, S=180^\\circ, W=270^\\circ$) และมุมเงย (Altitude, $\\mathrm{Alt}$)'
      ],
      formula: 'ระยะจุดเหนือศีรษะ (Zenith Distance):  z = 90° − Alt',
      formulaTex: 'z = 90^\\circ - \\mathrm{Alt}',
      actions: [
        {
          label: 'จำลองพิกัดขอบฟ้า (Az / Alt) ณ กรุงเทพฯ →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'bangkok';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            state.selectedStarId = 'betelgeuse';
            el.starPresetSelect.value = 'betelgeuse';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            state.showVisZones = false; el.chkShowVisZones.checked = false;
            switchTab('gui');
          }
        },
        {
          label: 'ลองยืนที่ศูนย์กลางมองกลุ่มดาวนายพราน →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'bangkok';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            state.selectedStarId = 'betelgeuse';
            el.starPresetSelect.value = 'betelgeuse';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            if (typeof enable3DConstellations === 'function') {
              enable3DConstellations(['Orion (นายพราน)', 'Ursa Major (หมีใหญ่)', 'Cassiopeia (ค้างคาว)', 'Crux (กางเขนใต้)']);
            }
            if (typeof setSphereViewMode === 'function') setSphereViewMode('inside');
            switchTab('gui');
          }
        }
      ]
    },
    {
      badge: 'บทที่ 2 • พื้นฐาน',
      title: 'ละติจูดผู้สังเกต ขั้วฟ้า และโซนการมองเห็นดาว 3 โซน',
      intro: 'แกนหมุนของโลกชี้ไปยังขั้วฟ้าเหนือ (NCP) และขั้วฟ้าใต้ (SCP) จากเรขาคณิตเส้นขนานจะได้กฎสำคัญที่สุดของการดูดาวคือ มุมเงยของขั้วฟ้าเท่ากับละติจูดของผู้สังเกตเสมอ',
      points: [
        'ซีกโลกเหนือ ($\\varphi > 0^\\circ$): ขั้วฟ้าเหนือ (NCP และดาวเหนือ Polaris) อยู่สูงจากขอบฟ้าทิศเหนือเป็นมุม $\\mathrm{Alt}_{\\mathrm{NCP}} = \\varphi$',
        'โซนที่ 1 ดาวค้างฟ้า (Circumpolar): ดาวที่อยู่ใกล้ขั้วฟ้าจนวงโคจรรอบวันไม่แตะขอบฟ้าเลย เงื่อนไขคือ $\\delta \\ge 90^\\circ - \\varphi$ (สำหรับซีกโลกเหนือ)',
        'โซนที่ 2 ดาวขึ้น-ตกปกติ: ดาวที่มี $-(90^\\circ - \\varphi) < \\delta < +(90^\\circ - \\varphi)$ จะมีจุดขึ้นและจุดตกทุกวัน',
        'โซนที่ 3 ดาวไม่ขึ้นพ้นขอบฟ้า: ดาวซีกใต้ที่มี $\\delta \\le -(90^\\circ - \\varphi)$ จะจมอยู่ใต้ขอบฟ้าตลอด 24 ชั่วโมง'
      ],
      formula: 'Alt_NCP = φ   |   เงื่อนไขดาวค้างฟ้า (ซีกเหนือ): δ ≥ 90° − φ   |   ไม่เคยขึ้น: δ ≤ −(90° − φ)',
      formulaTex: '\\mathrm{Alt}_{\\mathrm{NCP}} = \\varphi \\quad\\big|\\quad \\text{ดาวค้างฟ้า (ซีกเหนือ): }\\delta \\ge 90^\\circ - \\varphi \\quad\\big|\\quad \\text{ไม่เคยขึ้น: }\\delta \\le -(90^\\circ - \\varphi)',
      actions: [
        {
          label: 'ดูโซนดาวค้างฟ้าที่เชียงใหม่ (18.8°N) →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'chiangmai';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            state.selectedStarId = 'polaris';
            el.starPresetSelect.value = 'polaris';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            state.showVisZones = true; el.chkShowVisZones.checked = true;
            if (typeof enable3DConstellations === 'function') {
              enable3DConstellations(['Ursa Minor (หมีเล็ก)', 'Ursa Major (หมีใหญ่)', 'Cassiopeia (ค้างคาว)']);
            }
            switchTab('gui');
          }
        },
        {
          label: 'เปรียบเทียบที่เส้นศูนย์สูตร (0° ดาวทุกดวงขึ้น-ตก) →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'equator';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            state.showVisZones = true; el.chkShowVisZones.checked = true;
            switchTab('gui');
          }
        },
        {
          label: 'เปรียบเทียบที่ขั้วโลกเหนือ (90°N ดาวขนานขอบฟ้า) →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'northpole';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            switchTab('gui');
          }
        }
      ]
    },
    {
      badge: 'บทที่ 3 • ระดับกลาง',
      title: 'พิกัดศูนย์สูตรฟ้า (α, δ) เวลาดาราคติ (LST) และมุมชั่วโมง (HA)',
      intro: 'เนื่องจากพิกัดขอบฟ้าเปลี่ยนตลอดเวลาตามการหมุนของโลกและตำแหน่งผู้สังเกต นักดาราศาสตร์จึงใช้พิกัดศูนย์สูตรฟ้า (Equatorial Coordinates) ซึ่งตรึงอยู่กับทรงกลมฟ้าเป็นแผนที่มาตรฐาน',
      points: [
        'เดคลิเนชัน (Declination, $\\delta$): มุมวัดจากเส้นศูนย์สูตรฟ้าไปทางขั้วฟ้าเหนือ ($+0^\\circ$ ถึง $+90^\\circ$) หรือขั้วฟ้าใต้ ($-0^\\circ$ ถึง $-90^\\circ$)',
        'ไรต์แอสเซนชัน (Right Ascension, $\\alpha$): มุมวัดตามแนวเส้นศูนย์สูตรฟ้าจากจุดวสันตวิษุวัต ($\\gamma$) ไปทางทิศตะวันออก นิยมบอกเป็นหน่วยชั่วโมง ($24^{\\mathrm{h}} = 360^\\circ$ ดังนั้น $1^{\\mathrm{h}} = 15^\\circ$)',
        'เวลาดาราคติท้องถิ่น ($\\mathrm{LST}$): คือค่ามุมชั่วโมงของจุด $\\gamma$ หรือเทียบเท่ากับค่า $\\alpha$ ของดาวที่กำลังอยู่บนเส้นเมอริเดียนบนพอดีในขณะนั้น',
        'มุมชั่วโมง (Hour Angle, $H = \\mathrm{LST} - \\alpha$): บอกว่าดาวคล้อยผ่านเมอริเดียนไปทางทิศตะวันตกแล้วกี่ชั่วโมง ($H > 0$ อยู่ซีกตะวันตก, $H < 0$ หรือ $12^{\\mathrm{h}}\\text{–}24^{\\mathrm{h}}$ กำลังไต่ขึ้นทางซีกตะวันออก)'
      ],
      formula: 'H = (LST − α) mod 24h     |     มุมเงยขณะผ่านเมอริเดียนบน: Alt_max = 90° − |φ − δ|',
      formulaTex: 'H = (\\mathrm{LST} - \\alpha) \\bmod 24^{\\mathrm{h}} \\quad\\big|\\quad \\mathrm{Alt}_{\\max} = 90^\\circ - |\\varphi - \\delta|',
      actions: [
        {
          label: 'จำลองมุม HA และ Dec บนทรงกลม 3 มิติ →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            el.locationPresetSelect.value = 'bangkok';
            el.locationPresetSelect.dispatchEvent(new Event('change'));
            state.selectedStarId = 'vega';
            el.starPresetSelect.value = 'vega';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('clean');
            state.showEqArcs = true; el.chkShowEqArcs.checked = true;
            switchTab('gui');
          }
        },
        {
          label: 'เปิดห้องทดลองเปรียบเทียบเวลา 4 มาตรา →',
          run: () => {
            switchTab('analysis');
          }
        }
      ]
    },
    {
      badge: 'บทที่ 4 • ระดับกลาง',
      title: 'ระนาบสุริยวิถี ฤดูกาล และสมการเวลา (Analemma)',
      intro: 'เส้นทางปรากฏของดวงอาทิตย์ท่ามกลางกลุ่มดาวตลอดปีเรียกว่า เส้นสุริยวิถี (Ecliptic) ซึ่งเอียงทำมุม $\\varepsilon \\approx 23.44^\\circ$ กับเส้นศูนย์สูตรฟ้าเนื่องจากแกนหมุนของโลกเอียง',
      points: [
        'วันวสันตวิษุวัต (~20 มี.ค., จุด $\\gamma$): $\\alpha_\\odot = 0^{\\mathrm{h}},\\; \\delta_\\odot = 0^\\circ$ ดวงอาทิตย์ขึ้นทางทิศตะวันออกพอดี ($\\mathrm{Az} = 90^\\circ$)',
        'วันครีษมายัน (~21 มิ.ย.): $\\alpha_\\odot = 6^{\\mathrm{h}},\\; \\delta_\\odot = +23.44^\\circ$ ดวงอาทิตย์อ้อมเหนือสุด กลางวันยาวนานที่สุดในซีกโลกเหนือ',
        'วันศารทวิษุวัต (~23 ก.ย., จุดศารทวิษุวัต): $\\alpha_\\odot = 12^{\\mathrm{h}},\\; \\delta_\\odot = 0^\\circ$ กลางวันเท่ากับกลางคืน',
        'วันเหมายัน (~21 ธ.ค.): $\\alpha_\\odot = 18^{\\mathrm{h}},\\; \\delta_\\odot = -23.44^\\circ$ ดวงอาทิตย์อ้อมใต้สุด',
        'สมการเวลา (Equation of Time, EoT): ความรีของวงโคจรโลกร่วมกับความเอียงแกนโลก ทำให้ดวงอาทิตย์จริงเดินเร็วหรือช้ากว่านาฬิกาสูงสุดราว $\\pm 16$ นาที เกิดเป็นรอยทางรูปเลข 8 (Analemma)'
      ],
      formula: 'Equation of Time (EoT) = เวลาสุริยคติปรากฏจริง (LAST) − เวลาสุริยคติปานกลาง (LMT)',
      formulaTex: '\\mathrm{EoT} = \\mathrm{LAST} - \\mathrm{LMT}',
      actions: [
        {
          label: 'จำลองรอยทางเลข 8 (Analemma) บนทรงกลม 3 มิติ →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            state.selectedStarId = 'sun';
            el.starPresetSelect.value = 'sun';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('solar');
            state.showAnalemma = true; el.chkShowAnalemma.checked = true;
            switchTab('gui');
          }
        },
        {
          label: 'ดูกราฟ Analemma ตลอดปีในแท็บเวลา & วงโคจร →',
          run: () => {
            switchTab('analysis');
          }
        }
      ]
    },
    {
      badge: 'บทที่ 5 • ระดับประยุกต์',
      title: 'สามเหลี่ยมทรงกลมดาราศาสตร์ (P–Z–X) และการแปลงพิกัดเชิงคณิตศาสตร์',
      intro: 'หัวใจของการแปลงพิกัดระหว่างระบบศูนย์สูตรฟ้าและระบบขอบฟ้า คือการแก้สามเหลี่ยมทรงกลมที่เชื่อมจุดยอด 3 จุด ได้แก่ ขั้วฟ้าเหนือ (P), จุดเหนือศีรษะ (Z) และวัตถุท้องฟ้า (X)',
      points: [
        'ด้านทั้งสามของสามเหลี่ยม $P\\text{–}Z\\text{–}X$: ด้าน $PZ = 90^\\circ - \\varphi$ (โคละติจูด), ด้าน $PX = 90^\\circ - \\delta$ (ระยะเชิงขั้ว), ด้าน $ZX = 90^\\circ - \\mathrm{Alt} = z$ (ระยะจุดเหนือศีรษะ)',
        'มุมภายในที่ขั้วฟ้า $P$ เท่ากับมุมชั่วโมง $H$ (หรือ $360^\\circ - H$), มุมภายในที่จุดเหนือศีรษะ $Z$ สัมพันธ์กับมุมทิศ $\\mathrm{Az}$ และมุมที่ดาว $X$ คือมุมพารัลแลกติก ($q$)',
        'การใช้กฎโคไซน์ทรงกลมหา $\\mathrm{Alt}$ ทำได้โดยตรงเพราะ $\\mathrm{Alt} \\in [-90^\\circ, +90^\\circ]$ ค่า $\\arcsin$ จึงไม่กำกวม',
        'ข้อควรระวังในการหา $\\mathrm{Az}$: ห้ามใช้ $\\arcsin$ เพียงอย่างเดียวเพราะไม่ทราบว่าเป็นซีกเหนือหรือซีกใต้ ต้องใช้ทั้งสมการไซน์และโคไซน์ร่วมกันผ่านฟังก์ชัน $\\operatorname{atan2}(Y, X)$ เสมอ'
      ],
      formula: 'cos z = sin φ sin δ + cos φ cos δ cos H\nsin Az · sin z = −cos δ sin H   ,   cos Az · sin z = sin δ cos φ − cos δ sin φ cos H',
      formulaTex: '\\begin{aligned} \\cos z &= \\sin\\varphi\\sin\\delta + \\cos\\varphi\\cos\\delta\\cos H \\\\ \\sin\\mathrm{Az}\\sin z &= -\\cos\\delta\\sin H, \\qquad \\cos\\mathrm{Az}\\sin z = \\sin\\delta\\cos\\varphi - \\cos\\delta\\sin\\varphi\\cos H \\end{aligned}',
      actions: [
        {
          label: 'เปิดโหมดสามเหลี่ยม P–Z–X และดูวิธีแทนค่าทีละขั้น →',
          run: () => {
            state.targetHidden = false;
            setConversionDirection('eq2horiz');
            state.selectedStarId = 'arcturus';
            el.starPresetSelect.value = 'arcturus';
            el.starPresetSelect.dispatchEvent(new Event('change'));
            applySpherePreset('tri');
            const paramsCard = document.getElementById('disclosureParams');
            if (paramsCard) paramsCard.open = true;
            const stepDet = document.getElementById('stepByStepDetails');
            if (stepDet) stepDet.open = true;
            switchTab('gui');
          }
        }
      ]
    },
    {
      badge: 'บทที่ 6 • ระดับเจาะลึก',
      title: 'พิกัดดาราจักร การส่ายแกนโลก การหักเหแสง และมวลอากาศ (Airmass)',
      intro: 'ในการสังเกตการณ์จริงและการคำนวณความแม่นยำสูง ต้องเข้าใจระนาบอ้างอิงระดับดาราจักร รวมถึงผลกระทบทางกายภาพของโลกและชั้นบรรยากาศต่อแสงดาว',
      points: [
        'พิกัดดาราจักร (Galactic Coordinates, $l, b$): ใช้ระนาบทางช้างเผือกเป็นเส้นศูนย์สูตร มีจุดศูนย์กลางดาราจักร (GC, $l=0^\\circ, b=0^\\circ$) อยู่ในกลุ่มดาวคนยิงธนู และขั้วดาราจักรเหนือ (NGP) อยู่ในกลุ่มดาวผมเบเรนิซ',
        'การส่ายของแกนโลก (Axial Precession): แรงโน้มถ่วงดวงอาทิตย์และดวงจันทร์ทำให้แกนโลกส่ายครบรอบใน ~25,772 ปี จุด $\\gamma$ จึงเลื่อนถอยหลังปีละ ~50.3 พิลิปดา พิกัดดาวจึงต้องระบุยุค (เช่น J2000.0)',
        'การหักเหบรรยากาศ (Refraction, $\\Delta R$): อากาศหนาแน่นใกล้พื้นผิวทำให้แสงดาวเบนโค้งลง ดาวจึงปรากฏสูงกว่าตำแหน่งเรขาคณิตจริง (ที่ขอบฟ้า $\\Delta R \\approx 34$ ลิปดา)',
        'มวลอากาศสัมพัทธ์ (Airmass, $X \\approx \\sec z$): ที่จุดเหนือศีรษะ $X = 1.0$ เมื่อดาวคล้อยต่ำลงค่า $X$ จะเพิ่มขึ้น ทำให้แสงดาวถูกลดทอน (Atmospheric Extinction) มากขึ้นตามสมการ $m = m_0 + kX$'
      ],
      formula: 'ระยะเชิงมุมวงกลมใหญ่: cos θ = sin δ₁ sin δ₂ + cos δ₁ cos δ₂ cos(α₁ − α₂)   |   Airmass: X ≈ sec(z)',
      formulaTex: '\\cos\\theta = \\sin\\delta_1\\sin\\delta_2 + \\cos\\delta_1\\cos\\delta_2\\cos(\\alpha_1 - \\alpha_2) \\quad\\big|\\quad X \\approx \\sec z, \\quad m = m_0 + kX',
      actions: [
        {
          label: 'แสดงระนาบดาราจักร (GC / NGP) & พิกัดครบ 4 ระบบ →',
          run: () => {
            state.targetHidden = false;
            applySpherePreset('clean');
            state.showGalactic = true; el.chkShowGalactic.checked = true;
            const coordsCard = document.getElementById('disclosureCoords');
            if (coordsCard) coordsCard.open = true;
            switchTab('gui');
          }
        }
      ]
    }
  ];

  function renderLessonsUI() {
    el.lessonNavList.replaceChildren();
    LESSONS_DATA.forEach((ls, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lesson-nav-btn' + (idx === state.activeLessonIdx ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', idx === state.activeLessonIdx ? 'true' : 'false');
      btn.setAttribute('aria-controls', 'lessonContentCard');
      btn.setAttribute('tabindex', idx === state.activeLessonIdx ? '0' : '-1');
      const bdg = document.createElement('div');
      bdg.className = 'lesson-badge';
      bdg.textContent = ls.badge;
      const ttl = document.createElement('div');
      ttl.style.fontWeight = '600';
      ttl.style.fontSize = '0.84rem';
      ttl.textContent = ls.title;
      btn.append(bdg, ttl);
      btn.addEventListener('click', () => {
        state.activeLessonIdx = idx;
        renderLessonsUI();
      });
      btn.addEventListener('keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') nextIdx = (idx + 1) % LESSONS_DATA.length;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') nextIdx = (idx - 1 + LESSONS_DATA.length) % LESSONS_DATA.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = LESSONS_DATA.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          state.activeLessonIdx = nextIdx;
          renderLessonsUI();
          const nextBtn = el.lessonNavList.children[nextIdx];
          if (nextBtn) nextBtn.focus();
        }
      });
      el.lessonNavList.appendChild(btn);
    });

    const cur = LESSONS_DATA[state.activeLessonIdx] || LESSONS_DATA[0];
    el.lessonContentCard.replaceChildren();

    const h3 = document.createElement('h3');
    h3.textContent = cur.title;
    const pIntro = document.createElement('p');
    if (MathRender) {
      MathRender.renderInlineMathText(pIntro, cur.intro, cur.intro.replace(/\$/g, ''));
    } else {
      pIntro.textContent = cur.intro.replace(/\$/g, '');
    }

    const ul = document.createElement('ul');
    ul.className = 'lesson-key-points';
    cur.points.forEach((pt) => {
      const li = document.createElement('li');
      if (MathRender) {
        MathRender.renderInlineMathText(li, pt, pt.replace(/\$/g, ''));
      } else {
        li.textContent = pt.replace(/\$/g, '');
      }
      ul.appendChild(li);
    });

    const fBox = document.createElement('div');
    fBox.className = 'formula-box';
    const fStrong = document.createElement('strong');
    fStrong.textContent = 'สมการและความสัมพันธ์สำคัญ:';
    fBox.appendChild(fStrong);
    const fCode = document.createElement('div');
    fCode.className = 'formula-code';
    if (MathRender && cur.formulaTex) {
      MathRender.renderTex(fCode, cur.formulaTex, { displayMode: true, fallbackText: cur.formula });
    } else {
      fCode.textContent = cur.formula;
    }
    fBox.appendChild(fCode);

    const actRow = document.createElement('div');
    actRow.className = 'lesson-action-row';
    cur.actions.forEach((act, aIdx) => {
      const abtn = document.createElement('button');
      abtn.type = 'button';
      abtn.className = aIdx === 0 ? 'btn btn-primary' : 'btn';
      abtn.textContent = act.label;
      abtn.addEventListener('click', act.run);
      actRow.appendChild(abtn);
    });

    el.lessonContentCard.append(h3, pIntro, ul, fBox, actRow);
  }

  // ==========================================================
  // Tab 5A: Randomized Spherical Astronomy Calculation Quiz
  // ==========================================================
  let activeCalcQuiz = null;

  function generateNewCalcQuiz() {
    if (activeCalcQuiz?.missionId) {
      globalThis.GGieSimGamification?.clearMissionAssisted('spherical-astronomy', activeCalcQuiz.missionId);
    }
    const lvl = el.quizLevelSelect.value;
    el.calcQuizFeedback.classList.add('hidden');
    el.calcQuizInput.value = '';
    el.calcQuizSolutionDetails.open = false;

    const randInt = (lo, hi) => Math.floor(Math.random() * (hi - lo + 1)) + lo;

    if (lvl === 'basic') {
      const type = randInt(1, 3);
      if (type === 1) {
        const phi = randInt(8, 55);
        const dec = randInt(-25, 65);
        const zd = Math.abs(phi - dec);
        const altMax = 90 - zd;
        const dirTxt = dec > phi ? 'ทางทิศเหนือของจุดเหนือศีรษะ' : (dec < phi ? 'ทางทิศใต้ของจุดเหนือศีรษะ' : 'ตรงจุดเหนือศีรษะพอดี');
        const decSign = dec >= 0 ? '+' : '';
        activeCalcQuiz = {
          missionId: 'basic-1',
          prompt: `ผู้สังเกตอยู่ที่ละติจูด φ = +${phi}°N สังเกตดาวฤกษ์ที่มีเดคลิเนชัน δ = ${decSign}${dec}° ขณะที่ดาวดวงนี้กำลังผ่านเส้นเมอริเดียนบน (Upper Transit) จะมีมุมเงยสูงสุด (Alt_max) กี่องศา?`,
          promptTex: `ผู้สังเกตอยู่ที่ละติจูด $\\varphi = +${phi}^\\circ\\mathrm{N}$ สังเกตดาวฤกษ์ที่มีเดคลิเนชัน $\\delta = ${decSign}${dec}^\\circ$ ขณะที่ดาวดวงนี้กำลังผ่านเส้นเมอริเดียนบน (Upper Transit) จะมีมุมเงยสูงสุด ($\\mathrm{Alt}_{\\max}$) กี่องศา?`,
          unit: '°',
          answer: altMax,
          tol: 0.25,
          solTitle: 'การหามุมเงยสูงสุดขณะผ่านเมอริเดียนบน',
          solMath: `ระยะห่างเชิงมุมจากจุดเหนือศีรษะขณะผ่านเมอริเดียน: z_min = |φ − δ| = |${phi}° − (${dec}°)| = ${zd}° (${dirTxt})\nดังนั้น มุมเงยสูงสุด Alt_max = 90° − z_min = 90° − ${zd}° = ${altMax.toFixed(2)}°`,
          solTex: `\\begin{aligned} z_{\\min} &= |\\varphi - \\delta| = |${phi}^\\circ - (${dec}^\\circ)| = ${zd}^\\circ \\; (\\text{${dirTxt}}) \\\\ \\mathrm{Alt}_{\\max} &= 90^\\circ - z_{\\min} = 90^\\circ - ${zd}^\\circ = ${altMax.toFixed(2)}^\\circ \\end{aligned}`,
          sim: { lat: phi, ra: 90, dec, lst: 90, tri: false }
        };
      } else if (type === 2) {
        const lstH = randInt(0, 23);
        const lstM = randInt(0, 3) * 15;
        const raH = randInt(0, 23);
        const raM = randInt(0, 3) * 15;
        const lstHr = lstH + lstM / 60;
        const raHr = raH + raM / 60;
        const haHr = ((lstHr - raHr) % 24 + 24) % 24;
        activeCalcQuiz = {
          missionId: 'basic-2',
          prompt: `ณ เวลาหนึ่ง เวลาดาราคติท้องถิ่นของผู้สังเกตมีค่า LST = ${pad2(lstH)}h ${pad2(lstM)}m หากดาวเป้าหมายมีไรต์แอสเซนชัน α = ${pad2(raH)}h ${pad2(raM)}m มุมชั่วโมง (Hour Angle, H) ของดาวดวงนี้มีค่ากี่ชั่วโมงทศนิยม (ตอบในช่วง 0 ถึง 24 ชั่วโมง)?`,
          promptTex: `ณ เวลาหนึ่ง เวลาดาราคติท้องถิ่นของผู้สังเกตมีค่า $\\mathrm{LST} = ${pad2(lstH)}^{\\mathrm{h}}\\,${pad2(lstM)}^{\\mathrm{m}}$ หากดาวเป้าหมายมีไรต์แอสเซนชัน $\\alpha = ${pad2(raH)}^{\\mathrm{h}}\\,${pad2(raM)}^{\\mathrm{m}}$ มุมชั่วโมง ($H$) ของดาวดวงนี้มีค่ากี่ชั่วโมงทศนิยม (ตอบในช่วง $0$ ถึง $24$ ชั่วโมง)?`,
          unit: 'ชม.',
          answer: haHr,
          tol: 0.08,
          isModular24: true,
          solTitle: 'การคำนวณมุมชั่วโมงจาก LST และ α',
          solMath: `แปลงเป็นชั่วโมงทศนิยม: LST = ${lstHr.toFixed(2)}h , α = ${raHr.toFixed(2)}h\nจาก H = (LST − α) mod 24h = (${lstHr.toFixed(2)} − ${raHr.toFixed(2)}) mod 24h = ${haHr.toFixed(2)} ชั่วโมง (${(haHr * 15).toFixed(1)}°)`,
          solTex: `\\begin{aligned} \\mathrm{LST} &= ${lstHr.toFixed(2)}^{\\mathrm{h}}, \\qquad \\alpha = ${raHr.toFixed(2)}^{\\mathrm{h}} \\\\ H &= (\\mathrm{LST} - \\alpha) \\bmod 24^{\\mathrm{h}} = (${lstHr.toFixed(2)} - ${raHr.toFixed(2)}) \\bmod 24^{\\mathrm{h}} = ${haHr.toFixed(2)}\\;\\text{ชม.}\\;(${(haHr * 15).toFixed(1)}^\\circ) \\end{aligned}`,
          sim: { lat: 15, ra: raHr * 15, dec: 20, lst: lstHr * 15, tri: false }
        };
      } else {
        const phi = randInt(12, 62);
        const decMinCirc = 90 - phi;
        activeCalcQuiz = {
          missionId: 'basic-3',
          prompt: `ผู้สังเกตตั้งกล้องดูดาวอยู่ที่ละติจูด φ = +${phi}°N ดาวฤกษ์จะต้องมีค่าเดคลิเนชัน (δ) อย่างน้อยกี่องศาขึ้นไป จึงจะเป็น "ดาวค้างฟ้า (Circumpolar Star)" ที่ไม่ตกพ้นขอบฟ้าเลยตลอด 24 ชั่วโมง (ไม่คิดการหักเหแสง)?`,
          promptTex: `ผู้สังเกตตั้งกล้องดูดาวอยู่ที่ละติจูด $\\varphi = +${phi}^\\circ\\mathrm{N}$ ดาวฤกษ์จะต้องมีค่าเดคลิเนชัน ($\\delta$) อย่างน้อยกี่องศาขึ้นไป จึงจะเป็น "ดาวค้างฟ้า (Circumpolar Star)" ที่ไม่ตกพ้นขอบฟ้าเลยตลอด $24$ ชั่วโมง (ไม่คิดการหักเหแสง)?`,
          unit: '°',
          answer: decMinCirc,
          tol: 0.25,
          solTitle: 'เงื่อนไขเดคลิเนชันของดาวค้างฟ้าในซีกโลกเหนือ',
          solMath: `ขั้วฟ้าเหนืออยู่สูงจากขอบฟ้าทิศเหนือเป็นมุม Alt_NCP = φ = ${phi}°\nดาวจะไม่แตะขอบฟ้าเมื่อระยะเชิงขั้ว (90° − δ) ≤ φ\nดังนั้น δ ≥ 90° − ${phi}° = +${decMinCirc}°`,
          solTex: `\\begin{aligned} \\mathrm{Alt}_{\\mathrm{NCP}} &= \\varphi = ${phi}^\\circ \\\\ 90^\\circ - \\delta &\\le \\varphi \\implies \\delta \\ge 90^\\circ - ${phi}^\\circ = +${decMinCirc}^\\circ \\end{aligned}`,
          sim: { lat: phi, ra: 40, dec: decMinCirc, lst: 220, tri: false, visZones: true }
        };
      }
    } else {
      const type = randInt(1, 3);
      if (type === 1) {
        const phi = randInt(10, 50);
        const dec = randInt(-15, 45);
        const haH = randInt(2, 5);
        const Hdeg = haH * 15;
        const hv = eqToHorizVector(0, dec, Hdeg, phi);
        const decSign = dec >= 0 ? '+' : '';
        const sinVal = Math.sin(hv.altDeg * DEG2RAD).toFixed(5);
        activeCalcQuiz = {
          missionId: 'advanced-1',
          prompt: `ผู้สังเกตที่ละติจูด φ = +${phi}°N สังเกตดาวฤกษ์ที่มีเดคลิเนชัน δ = ${decSign}${dec}° ขณะที่ดาวมีมุมชั่วโมง H = ${haH}h 00m (${Hdeg}°) จงคำนวณมุมเงยเรขาคณิต (Alt₀) ของดาวดวงนี้ในหน่วยองศา (ทศนิยม 2 ตำแหน่ง)`,
          promptTex: `ผู้สังเกตที่ละติจูด $\\varphi = +${phi}^\\circ\\mathrm{N}$ สังเกตดาวฤกษ์ที่มีเดคลิเนชัน $\\delta = ${decSign}${dec}^\\circ$ ขณะที่ดาวมีมุมชั่วโมง $H = ${haH}^{\\mathrm{h}}\\,00^{\\mathrm{m}}\\;(${Hdeg}^\\circ)$ จงคำนวณมุมเงยเรขาคณิต ($\\mathrm{Alt}_0$) ของดาวดวงนี้ในหน่วยองศา (ทศนิยม 2 ตำแหน่ง)`,
          unit: '°',
          answer: hv.altDeg,
          tol: 0.35,
          solTitle: 'การใช้กฎโคไซน์ทรงกลมบนสามเหลี่ยม P–Z–X',
          solMath: `จาก sin(Alt₀) = sin(δ)·sin(φ) + cos(δ)·cos(φ)·cos(H)\nแทนค่า φ = ${phi}°, δ = ${dec}°, H = ${Hdeg}°:\nsin(Alt₀) = sin(${dec}°)·sin(${phi}°) + cos(${dec}°)·cos(${phi}°)·cos(${Hdeg}°) = ${sinVal}\nดังนั้น Alt₀ = arcsin(${sinVal}) = ${hv.altDeg.toFixed(2)}° (และมุมทิศ Az = ${hv.azDeg.toFixed(2)}°)`,
          solTex: `\\begin{aligned} \\sin(\\mathrm{Alt}_0) &= \\sin\\delta\\sin\\varphi + \\cos\\delta\\cos\\varphi\\cos H \\\\ &= \\sin(${dec}^\\circ)\\sin(${phi}^\\circ) + \\cos(${dec}^\\circ)\\cos(${phi}^\\circ)\\cos(${Hdeg}^\\circ) = ${sinVal} \\\\ \\mathrm{Alt}_0 &= \\arcsin(${sinVal}) = ${hv.altDeg.toFixed(2)}^\\circ \\qquad (\\mathrm{Az} = ${hv.azDeg.toFixed(2)}^\\circ) \\end{aligned}`,
          sim: { lat: phi, ra: 60, dec, lst: mod360(60 + Hdeg), tri: true }
        };
      } else if (type === 2) {
        const phi = randInt(14, 48);
        const dec = randInt(-20, 22);
        const cosAzRise = Math.sin(dec * DEG2RAD) / Math.cos(phi * DEG2RAD);
        const azRise = Math.acos(clamp(cosAzRise, -1, 1)) * RAD2DEG;
        const decSign = dec >= 0 ? '+' : '';
        activeCalcQuiz = {
          missionId: 'advanced-2',
          prompt: `ณ เมืองแห่งหนึ่งที่ละติจูด φ = +${phi}°N ดาวฤกษ์ดวงหนึ่งมีเดคลิเนชัน δ = ${decSign}${dec}° จงหามุมทิศขณะดาวขึ้นที่ขอบฟ้าเรขาคณิต (Az_rise, Alt₀ = 0°) ในหน่วยองศา (ทศนิยม 2 ตำแหน่ง)`,
          promptTex: `ณ เมืองแห่งหนึ่งที่ละติจูด $\\varphi = +${phi}^\\circ\\mathrm{N}$ ดาวฤกษ์ดวงหนึ่งมีเดคลิเนชัน $\\delta = ${decSign}${dec}^\\circ$ จงหามุมทิศขณะดาวขึ้นที่ขอบฟ้าเรขาคณิต ($\\mathrm{Az}_{\\text{rise}},\\; \\mathrm{Alt}_0 = 0^\\circ$) ในหน่วยองศา (ทศนิยม 2 ตำแหน่ง)`,
          unit: '°',
          answer: azRise,
          tol: 0.35,
          solTitle: 'การหามุมทิศขณะดาวขึ้น (Alt₀ = 0°)',
          solMath: `ที่ขอบฟ้า Alt₀ = 0° (ระยะจุดเหนือศีรษะ z = 90°) จากกฎโคไซน์ทรงกลมบนด้าน PX:\nsin(δ) = sin(Alt₀)·sin(φ) + cos(Alt₀)·cos(φ)·cos(Az)  →  cos(Az) = sin(δ) / cos(φ)\ncos(Az) = sin(${dec}°) / cos(${phi}°) = ${cosAzRise.toFixed(5)}\nเนื่องจากดาวกำลังขึ้นทางซีกตะวันออก (0° < Az < 180°) จึงได้ Az_rise = arccos(${cosAzRise.toFixed(5)}) = ${azRise.toFixed(2)}°`,
          solTex: `\\begin{aligned} \\sin\\delta &= \\sin\\mathrm{Alt}_0\\sin\\varphi + \\cos\\mathrm{Alt}_0\\cos\\varphi\\cos\\mathrm{Az} \\implies \\cos\\mathrm{Az} = \\dfrac{\\sin\\delta}{\\cos\\varphi} \\\\ \\cos\\mathrm{Az} &= \\dfrac{\\sin(${dec}^\\circ)}{\\cos(${phi}^\\circ)} = ${cosAzRise.toFixed(5)} \\\\ \\mathrm{Az}_{\\text{rise}} &= \\arccos(${cosAzRise.toFixed(5)}) = ${azRise.toFixed(2)}^\\circ \\quad (0^\\circ < \\mathrm{Az} < 180^\\circ) \\end{aligned}`,
          sim: { lat: phi, ra: 90, dec, lst: mod360(90 - Math.acos(clamp(-Math.tan(phi * DEG2RAD) * Math.tan(dec * DEG2RAD), -1, 1)) * RAD2DEG), tri: true }
        };
      } else {
        const pairs = [
          ['vega', 'altair'],
          ['vega', 'deneb'],
          ['sirius', 'betelgeuse'],
          ['betelgeuse', 'rigel'],
          ['arcturus', 'vega'],
          ['capella', 'sirius']
        ];
        const pick = pairs[randInt(0, pairs.length - 1)];
        const s1 = BUILTIN_STARS.find((s) => s.id === pick[0]);
        const s2 = BUILTIN_STARS.find((s) => s.id === pick[1]);
        const sep = computeAngularSeparation(s1.raDeg, s1.decDeg, s2.raDeg, s2.decDeg);
        const s1Name = s1.name.split(' (')[0];
        const s2Name = s2.name.split(' (')[0];
        const d1Sign = s1.decDeg >= 0 ? '+' : '';
        const d2Sign = s2.decDeg >= 0 ? '+' : '';
        const deltaAlpha = Math.abs(s1.raDeg - s2.raDeg).toFixed(2);
        const cosTheta = Math.cos(sep.sepDeg * DEG2RAD).toFixed(5);
        activeCalcQuiz = {
          missionId: 'advanced-3',
          prompt: `กำหนดพิกัด J2000 ของดาว ${s1Name} (α₁ = ${s1.raDeg.toFixed(2)}°, δ₁ = ${d1Sign}${s1.decDeg.toFixed(2)}°) และดาว ${s2Name} (α₂ = ${s2.raDeg.toFixed(2)}°, δ₂ = ${d2Sign}${s2.decDeg.toFixed(2)}°) จงหาระยะห่างเชิงมุมบนวงกลมใหญ่ (θ) ระหว่างดาวทั้งสองดวงในหน่วยองศา`,
          promptTex: `กำหนดพิกัด J2000 ของดาว ${s1Name} ($\\alpha_1 = ${s1.raDeg.toFixed(2)}^\\circ,\\; \\delta_1 = ${d1Sign}${s1.decDeg.toFixed(2)}^\\circ$) และดาว ${s2Name} ($\\alpha_2 = ${s2.raDeg.toFixed(2)}^\\circ,\\; \\delta_2 = ${d2Sign}${s2.decDeg.toFixed(2)}^\\circ$) จงหาระยะห่างเชิงมุมบนวงกลมใหญ่ ($\\theta$) ระหว่างดาวทั้งสองดวงในหน่วยองศา`,
          unit: '°',
          answer: sep.sepDeg,
          tol: 0.35,
          solTitle: 'การหาระยะห่างเชิงมุมระหว่างดาวสองดวงบนวงกลมใหญ่',
          solMath: `จาก cos(θ) = sin(δ₁)·sin(δ₂) + cos(δ₁)·cos(δ₂)·cos(α₁ − α₂)\nΔα = |${s1.raDeg.toFixed(2)}° − ${s2.raDeg.toFixed(2)}°| = ${deltaAlpha}°\ncos(θ) = ${cosTheta}  →  θ = ${sep.sepDeg.toFixed(2)}°`,
          solTex: `\\begin{aligned} \\Delta\\alpha &= |${s1.raDeg.toFixed(2)}^\\circ - ${s2.raDeg.toFixed(2)}^\\circ| = ${deltaAlpha}^\\circ \\\\ \\cos\\theta &= \\sin\\delta_1\\sin\\delta_2 + \\cos\\delta_1\\cos\\delta_2\\cos\\Delta\\alpha = ${cosTheta} \\\\ \\theta &= \\arccos(${cosTheta}) = ${sep.sepDeg.toFixed(2)}^\\circ \\end{aligned}`,
          sim: { lat: 15, ra: s1.raDeg, dec: s1.decDeg, lst: mod360((s1.raDeg + s2.raDeg) * 0.5), sepPair: pick }
        };
      }
    }

    if (MathRender && activeCalcQuiz.promptTex) {
      MathRender.renderInlineMathText(el.calcQuizPrompt, activeCalcQuiz.promptTex, activeCalcQuiz.prompt);
    } else {
      el.calcQuizPrompt.textContent = activeCalcQuiz.prompt;
    }
    el.calcQuizUnitTag.textContent = activeCalcQuiz.unit;
    el.calcQuizSolTitle.textContent = activeCalcQuiz.solTitle;
    if (MathRender && activeCalcQuiz.solTex) {
      MathRender.renderTex(el.calcQuizSolMath, activeCalcQuiz.solTex, { displayMode: true, fallbackText: activeCalcQuiz.solMath });
    } else {
      el.calcQuizSolMath.textContent = activeCalcQuiz.solMath;
    }
  }

  function checkCalcQuiz() {
    if (!activeCalcQuiz) return;
    const val = parseFloat(el.calcQuizInput.value);
    el.calcQuizFeedback.classList.remove('hidden', 'correct', 'wrong');
    if (!Number.isFinite(val)) {
      el.calcQuizFeedback.classList.add('wrong');
      el.calcQuizFeedback.textContent = 'กรุณาป้อนตัวเลขคำตอบก่อนกดตรวจ';
      return;
    }
    const rawDiff = Math.abs(val - activeCalcQuiz.answer);
    const diff = activeCalcQuiz.isModular24 ? Math.min(rawDiff, Math.abs(24 - (rawDiff % 24))) : rawDiff;
    if (diff <= activeCalcQuiz.tol) {
      el.calcQuizFeedback.classList.add('correct');
      el.calcQuizFeedback.textContent = `ถูกต้อง! คำตอบแม่นยำคือ ${activeCalcQuiz.answer.toFixed(2)} ${activeCalcQuiz.unit} (คลาดเคลื่อน ${diff.toFixed(2)} ${activeCalcQuiz.unit})`;
      if (activeCalcQuiz.missionId) {
        const gam = globalThis.GGieSimGamification;
        gam?.recordMissionComplete('spherical-astronomy', activeCalcQuiz.missionId, {
          solvedBySelf: !gam.isMissionAssisted('spherical-astronomy', activeCalcQuiz.missionId)
        });
      }
    } else {
      el.calcQuizFeedback.classList.add('wrong');
      el.calcQuizFeedback.textContent = `ยังไม่ตรง คำตอบที่ถูกต้องคือ ${activeCalcQuiz.answer.toFixed(2)} ${activeCalcQuiz.unit} — กดเปิดดูวิธีแทนค่าสมการด้านล่างหรือกดจำลองบนทรงกลม 3 มิติได้เลย`;
    }
  }

  el.calcQuizSolutionDetails?.addEventListener('toggle', () => {
    if (el.calcQuizSolutionDetails.open && activeCalcQuiz?.missionId) {
      globalThis.GGieSimGamification?.markMissionAssisted('spherical-astronomy', activeCalcQuiz.missionId);
    }
  });
  el.newCalcQuizBtn.addEventListener('click', generateNewCalcQuiz);
  el.quizLevelSelect.addEventListener('change', generateNewCalcQuiz);
  el.checkCalcQuizBtn.addEventListener('click', checkCalcQuiz);
  el.calcQuizInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); checkCalcQuiz(); }
  });

  el.simCalcQuiz3DBtn.addEventListener('click', () => {
    if (!activeCalcQuiz || !activeCalcQuiz.sim) return;
    const s = activeCalcQuiz.sim;
    state.targetHidden = false;
    setConversionDirection('eq2horiz');
    setTimeMode('lst');
    state.latDeg = s.lat;
    el.latInput.value = s.lat.toFixed(4);
    el.latSlider.value = s.lat;
    markCustomLocation();

    state.selectedStarId = 'manual';
    el.starPresetSelect.value = 'manual';
    state.raDeg = mod360(s.ra);
    state.decDeg = clamp(s.dec, -90, 90);
    state.usePrecession = false;
    el.chkPrecession.checked = false;
    setRefraction(false);
    state.customTargetLabel = '';
    state.highlightedConstName = '';
    state.customInspectVmag = null;
    updateStarMetaUI();
    syncEqInputsFromState('quizSim');

    state.directLstDeg = mod360(s.lst);
    el.lstDirectDeg.value = state.directLstDeg.toFixed(2);
    el.lstDirectSlider.value = state.directLstDeg.toFixed(1);

    applySpherePreset(s.tri ? 'tri' : 'clean');
    state.showVisZones = Boolean(s.visZones);
    el.chkShowVisZones.checked = Boolean(s.visZones);

    if (s.sepPair) {
      state.sepObjA = s.sepPair[0];
      state.sepObjB = s.sepPair[1];
      el.sepObjASelect.value = s.sepPair[0];
      el.sepObjBSelect.value = s.sepPair[1];
      state.showSepArc3D = true;
      el.chkShowSepArc3D.checked = true;
      state.showAllStars = true;
      el.chkShowAllStars.checked = true;
    } else {
      state.showSepArc3D = false;
      el.chkShowSepArc3D.checked = false;
    }

    switchTab('gui');
  });

  // ==========================================================
  // Tab 5B: Blind 2D Sky Chart Reading Challenge
  // ==========================================================
  const BLIND_SCENARIOS = [
    { lat: 15,  hem: 'N', rotDeg: 0,   q1Correct: 'N_top', q2Correct: 'lat_15N', desc: 'ซีกโลกเหนือเขตร้อน (~15°N) ทิศเหนืออยู่ด้านบน สังเกตได้จากดาวเหนือ (Polaris) และกลุ่มดาวหมีเล็ก/แคสสิโอเปีย (ค้างคาว) อยู่ใกล้ขอบฟ้าด้านบนสูงราว 15°' },
    { lat: 50,  hem: 'N', rotDeg: 0,   q1Correct: 'N_top', q2Correct: 'lat_50N', desc: 'ซีกโลกเหนือละติจูดกลาง (~50°N) ทิศเหนืออยู่ด้านบน ขั้วฟ้าเหนือ (Polaris) อยู่สูงเกือบกึ่งกลางระหว่างขอบฟ้ากับจุดเหนือศีรษะ' },
    { lat: 15,  hem: 'N', rotDeg: 180, q1Correct: 'N_bot', q2Correct: 'lat_15N', desc: 'ซีกโลกเหนือเขตร้อน (~15°N) แต่หมุนแผนที่ให้ทิศใต้อยู่ด้านบน ทิศเหนืออยู่ด้านล่าง สังเกตจาก Polaris และกลุ่มดาวซีกเหนือไปปรากฏใกล้ขอบวงด้านล่าง' },
    { lat: -35, hem: 'S', rotDeg: 0,   q1Correct: 'S_hem_N_top', q2Correct: 'lat_35S', desc: 'ซีกโลกใต้ (~35°S เช่น ซิดนีย์) ทิศเหนืออยู่ด้านบน ทิศใต้อยู่ด้านล่าง สังเกตจากกลุ่มดาวกางเขนใต้ (Crux) และเซนทอรัสอยู่สูงทางด้านล่างของแผนที่ และไม่เห็นดาวเหนือ Polaris' }
  ];

  let activeBlindScenario = null;

  function generateNewBlindChart() {
    if (activeBlindScenario?.missionId) {
      globalThis.GGieSimGamification?.clearMissionAssisted('spherical-astronomy', activeBlindScenario.missionId);
    }
    const pickIdx = Math.floor(Math.random() * BLIND_SCENARIOS.length);
    const pick = BLIND_SCENARIOS[pickIdx];
    const lstRand = Math.floor(Math.random() * 24) * 15;
    activeBlindScenario = { ...pick, missionId: `blind-${pickIdx}`, lstDeg: lstRand };
    state.blindRevealed = false;
    el.blindChartFeedback.classList.add('hidden');

    const q1Opts = [
      { val: 'N_top', text: 'ผู้สังเกตอยู่ซีกโลกเหนือ • ทิศเหนือ (N) อยู่ด้านบนของแผนที่' },
      { val: 'N_bot', text: 'ผู้สังเกตอยู่ซีกโลกเหนือ • ทิศเหนือ (N) อยู่ด้านล่างของแผนที่' },
      { val: 'S_hem_N_top', text: 'ผู้สังเกตอยู่ซีกโลกใต้ • ทิศเหนือ (N) อยู่ด้านบน ทิศใต้ (S) อยู่ด้านล่าง' }
    ];
    el.blindQ1Options.replaceChildren();
    q1Opts.forEach((o) => {
      const lbl = document.createElement('label');
      lbl.className = 'mc-option-label';
      const inp = document.createElement('input');
      inp.type = 'radio';
      inp.name = 'blindQ1';
      inp.value = o.val;
      const sp = document.createElement('span');
      sp.textContent = o.text;
      lbl.append(inp, sp);
      el.blindQ1Options.appendChild(lbl);
    });

    const q2Opts = [
      { val: 'lat_15N', text: 'ละติจูดเขตร้อนซีกเหนือ ประมาณ 15°N (เช่น ประเทศไทย)' },
      { val: 'lat_50N', text: 'ละติจูดกลางซีกเหนือ ประมาณ 50°N (เช่น ยุโรป)' },
      { val: 'lat_35S', text: 'ละติจูดกลางซีกใต้ ประมาณ 35°S (เช่น ออสเตรเลีย)' }
    ];
    el.blindQ2Options.replaceChildren();
    q2Opts.forEach((o) => {
      const lbl = document.createElement('label');
      lbl.className = 'mc-option-label';
      const inp = document.createElement('input');
      inp.type = 'radio';
      inp.name = 'blindQ2';
      inp.value = o.val;
      const sp = document.createElement('span');
      sp.textContent = o.text;
      lbl.append(inp, sp);
      el.blindQ2Options.appendChild(lbl);
    });

    drawBlindSkyChart();
  }

  function drawBlindSkyChart() {
    if (!activeBlindScenario) return;
    const canvas = el.blindSkyCanvas;
    const stageRect = el.blindSkyStage.getBoundingClientRect();
    const w = el.blindSkyStage.clientWidth || Math.round(stageRect.width);
    const h = el.blindSkyStage.clientHeight || Math.round(stageRect.height);
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(bw / w, bh / h);
    const isNv = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'night-vision';
    const isW = !isNv && state.blindWhiteMode;
    ctx.fillStyle = isNv ? '#050000' : (isW ? '#ffffff' : '#07090e');
    ctx.fillRect(0, 0, w, h);

    const size = Math.min(w, h);
    const pad = Math.max(8, size * 0.03);
    const cx = w * 0.5, cy = h * 0.5;
    const R_outer = (size * 0.5) - pad;
    const R = R_outer * 0.89;
    const rot = activeBlindScenario.rotDeg * DEG2RAD;

    ctx.beginPath();
    ctx.arc(cx, cy, R_outer, 0, Math.PI * 2);
    ctx.fillStyle = isW ? '#fafaf9' : '#0b0e16';
    ctx.fill();
    ctx.strokeStyle = isW ? '#d4d4d8' : '#272c3a';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = isW ? '#ffffff' : '#090d18';
    ctx.fill();

    const projB = (azDeg, altDeg) => {
      const zRad = ((90 - clamp(altDeg, -45, 90)) / 2) * DEG2RAD;
      const r = R * Math.tan(zRad);
      const azR = (azDeg * DEG2RAD) + rot;
      return { px: cx - r * Math.sin(azR), py: cy - r * Math.cos(azR) };
    };

    for (let deg = 0; deg < 360; deg += 5) {
      const azR = (deg * DEG2RAD) + rot;
      const isCard = deg % 90 === 0;
      const tLen = isCard ? 6 : (deg % 10 === 0 ? 4.5 : 2.5);
      ctx.beginPath();
      ctx.moveTo(cx - R * Math.sin(azR), cy - R * Math.cos(azR));
      ctx.lineTo(cx - (R + tLen) * Math.sin(azR), cy - (R + tLen) * Math.cos(azR));
      ctx.strokeStyle = isW ? '#3f3f46' : '#64748b';
      ctx.lineWidth = deg % 10 === 0 ? 0.9 : 0.55;
      ctx.stroke();

      if (isCard && state.blindRevealed) {
        const cMap = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        const lr = (R + R_outer) * 0.5 + 1;
        ctx.font = '700 12px "Sarabun", "Kanit", sans-serif';
        ctx.fillStyle = isW ? '#b91c1c' : '#fde047';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cMap[deg], cx - lr * Math.sin(azR), cy - lr * Math.cos(azR));
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    [30, 60].forEach((alt) => {
      const rr = R * Math.tan(((90 - alt) / 2) * DEG2RAD);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = isW ? 'rgba(24,24,27,0.10)' : 'rgba(148,163,184,0.14)';
      ctx.setLineDash([2, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    const pStars = {};
    Object.keys(SKY_STARS).forEach((k) => {
      const st = SKY_STARS[k];
      const hv = eqToHorizVector(st.ra, st.dec, activeBlindScenario.lstDeg, activeBlindScenario.lat);
      const p = projB(hv.azDeg, hv.altDeg);
      pStars[k] = { ...st, altDeg: hv.altDeg, px: p.px, py: p.py };
    });

    ctx.strokeStyle = isW ? 'rgba(24, 24, 27, 0.24)' : 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 0.85;
    CONSTELLATIONS.forEach((con) => {
      con.lines.forEach(([k1, k2]) => {
        const s1 = pStars[k1], s2 = pStars[k2];
        if (!s1 || !s2 || (s1.altDeg < -5 && s2.altDeg < -5)) return;
        ctx.beginPath();
        ctx.moveTo(s1.px, s1.py);
        ctx.lineTo(s2.px, s2.py);
        ctx.stroke();
      });
    });

    Object.keys(pStars).forEach((k) => {
      const s = pStars[k];
      if (s.altDeg < 0) return;
      const rDot = clamp(4.1 - s.mag * 0.7, 1.0, 4.8);
      ctx.beginPath();
      ctx.arc(s.px, s.py, rDot, 0, Math.PI * 2);
      ctx.fillStyle = isW ? '#09090b' : '#f4f4f5';
      ctx.fill();
    });

    if (state.blindRevealed) {
      // Draw revealed Equator & Pole marker
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 180; i++) {
        const hv = eqToHorizVector(i * 2, 0, activeBlindScenario.lstDeg, activeBlindScenario.lat);
        if (hv.altDeg >= 0) {
          const p = projB(hv.azDeg, hv.altDeg);
          if (!started) { ctx.moveTo(p.px, p.py); started = true; }
          else ctx.lineTo(p.px, p.py);
        } else started = false;
      }
      ctx.strokeStyle = isW ? '#0284c7' : '#38bdf8';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      const poleDec = activeBlindScenario.lat >= 0 ? 90 : -90;
      const poleHv = eqToHorizVector(0, poleDec, activeBlindScenario.lstDeg, activeBlindScenario.lat);
      const pPole = projB(poleHv.azDeg, poleHv.altDeg);
      ctx.beginPath();
      ctx.arc(pPole.px, pPole.py, 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.font = '700 10px "Sarabun", "Kanit", sans-serif';
      ctx.fillStyle = '#ef4444';
      ctx.fillText(activeBlindScenario.lat >= 0 ? `NCP (Alt ${activeBlindScenario.lat}°)` : `SCP (Alt ${Math.abs(activeBlindScenario.lat)}°)`, pPole.px + 8, pPole.py);
    }

    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = isW ? '#18181b' : '#3f4758';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
    if (isNv && canvas.width > 0 && canvas.height > 0) {
      const tmp = document.createElement('canvas');
      tmp.width = canvas.width;
      tmp.height = canvas.height;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.filter = 'url(#nightVisionFilter)';
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    }
  }

  el.blindChartThemeBtn.addEventListener('click', () => {
    state.blindWhiteMode = !state.blindWhiteMode;
    el.blindSkyStage.classList.toggle('white-mode', state.blindWhiteMode);
    drawBlindSkyChart();
  });

  el.newBlindChartBtn.addEventListener('click', generateNewBlindChart);

  el.revealBlindLabelsBtn.addEventListener('click', () => {
    state.blindRevealed = !state.blindRevealed;
    if (state.blindRevealed && activeBlindScenario?.missionId) {
      globalThis.GGieSimGamification?.markMissionAssisted('spherical-astronomy', activeBlindScenario.missionId);
    }
    drawBlindSkyChart();
  });

  el.checkBlindChartBtn.addEventListener('click', () => {
    if (!activeBlindScenario) return;
    const q1Sel = document.querySelector('input[name="blindQ1"]:checked');
    const q2Sel = document.querySelector('input[name="blindQ2"]:checked');
    if (!q1Sel || !q2Sel) {
      el.blindChartFeedback.classList.remove('hidden', 'correct', 'wrong');
      el.blindChartFeedback.classList.add('wrong');
      el.blindChartFeedback.textContent = 'กรุณาเลือกคำตอบให้ครบทั้ง 2 ข้อก่อนกดตรวจ';
      return;
    }
    const ok1 = q1Sel.value === activeBlindScenario.q1Correct;
    const ok2 = q2Sel && q2Sel.value === activeBlindScenario.q2Correct;

    state.blindRevealed = true;
    drawBlindSkyChart();

    el.blindChartFeedback.classList.remove('hidden', 'correct', 'wrong');
    if (ok1 && ok2) {
      el.blindChartFeedback.classList.add('correct');
      el.blindChartFeedback.textContent = `ถูกต้องครบทั้ง 2 ข้อ! เฉลย: ${activeBlindScenario.desc}`;
      if (activeBlindScenario.missionId) {
        const gam = globalThis.GGieSimGamification;
        gam?.recordMissionComplete('spherical-astronomy', activeBlindScenario.missionId, {
          solvedBySelf: !gam.isMissionAssisted('spherical-astronomy', activeBlindScenario.missionId)
        });
      }
    } else {
      el.blindChartFeedback.classList.add('wrong');
      el.blindChartFeedback.textContent = `ข้อที่ 1 ${ok1 ? 'ถูก' : 'ผิด'} • ข้อที่ 2 ${ok2 ? 'ถูก' : 'ผิด'} — เฉลย: ${activeBlindScenario.desc}`;
    }
  });



    return {
      LESSONS_DATA,
      BLIND_SCENARIOS,
      renderLessonsUI,
      generateNewCalcQuiz,
      checkCalcQuiz,
      generateNewBlindChart,
      drawBlindSkyChart
    };
  }

  const api = { createLessonsQuizController };
  root.SphericalLessonsQuiz = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
