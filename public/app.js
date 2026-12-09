const App = (() => {
  let state = {
    authToken: localStorage.getItem("kkvn_auth_token") || "",
    currentUser: null,
    permissions: {
      canViewCost: false,
      canApproveQuote: false,
      canManageCatalog: false,
      canManageUsers: false,
      canViewAllQuotes: true,
      canDeleteQuote: false,
      canExportExcel: false,
    },
    users: [],
    usersAdminList: [],
    auditLogs: [],
    rolePresets: {},
    models: [],
    equipment: [],
    quotations: [],
    deletedQuotations: [],
    showDeletedTrash: false,
    activeTab: "flow1",

    // Flow 1 state
    f1: {
      productLine: "FSD 0.5",
      modelCode: "55",
      flowSearch: "",
      projectName: "",
      customerName: "",
      excludedComponents: {},
      excludedDefaultInsts: {},
      specDetailLevel: "basic",
      mgmtFeePercent: 5,
      vatPercent: 8,
      noteInstallTrans: "Giá trên chưa bao gồm chi phí lắp đặt và vận chuyển.",
    },

    // Flow 2 active quotation state & multi-area / grouping UI helpers
    activeQuote: null,
    revisionsList: [],
    quickAddTargetSecIdx: 0,
    quickTowerProdLine: "FSD 0.5",
    quickTowerModelCode: "55",
    quickTowerInsertMode: "itemized",
    quickAddSelectedIds: {
      quickAddInstSelect: "",
      quickAddFanPumpSelect: "",
      quickAddServiceSelect: "",
    },
    selectedGroupItemKeys: [],
    customGroupNameInput: "",

    // Catalog & filter state
    catFilterProd: "ALL",
    catModelSearch: "",
    catModelSort: "default",
    equipFilterCat: "ALL",
    equipSearch: "",
    equipSort: "default",
    quoteSearch: "",
    quoteStatusFilter: "ALL",

    // Editing user modal state
    editingUser: null,

    // Print / Export template & center watermark preferences
    printTemplate: (() => {
      try {
        return (
          JSON.parse(localStorage.getItem("kkvn_print_prefs") || "{}")
            .printTemplate || "classic"
        );
      } catch {
        return "classic";
      }
    })(),
    printWatermark: (() => {
      try {
        const p = JSON.parse(localStorage.getItem("kkvn_print_prefs") || "{}");
        return p.printWatermark !== undefined
          ? Boolean(p.printWatermark)
          : true;
      } catch {
        return true;
      }
    })(),
    printWatermarkOpacity: (() => {
      try {
        return Number(
          JSON.parse(localStorage.getItem("kkvn_print_prefs") || "{}")
            .printWatermarkOpacity || 0.1,
        );
      } catch {
        return 0.1;
      }
    })(),
    printWatermarkSize: (() => {
      try {
        return Number(
          JSON.parse(localStorage.getItem("kkvn_print_prefs") || "{}")
            .printWatermarkSize || 490,
        );
      } catch {
        return 490;
      }
    })(),
    printPickerOpen: false,
    watermarkDataUrlCache: {},

    // Notifications & realtime sync state (Mã 18 & Mã 19)
    notifications: [],
    unreadNotifications: 0,
    lastSeenNotifId: 0,
    notifPollTimer: null,
    activeQuoteDirty: false,
    activeQuoteRemoteUpdate: null,
    lastQuotesFingerprint: "",
    syncInFlight: false,
  };

  const PERM_DEFINITIONS = [
    {
      key: "canViewCost",
      label: "Xem Giá Cost nội bộ & Biên lợi nhuận",
      desc: "Hiển thị cột Giá Cost (Sheet 1 Excel) và lợi nhuận gộp trong Báo giá cơ bản, Báo giá chi tiết & Danh mục.",
    },
    {
      key: "canApproveQuote",
      label: "Phê duyệt / Từ chối Báo giá",
      desc: "Cho phép bấm nút Phê duyệt báo giá (Duyệt giá báo) hoặc yêu cầu chỉnh sửa.",
    },
    {
      key: "canManageCatalog",
      label: "Quản lý Danh mục & Đồng bộ Excel",
      desc: "Thêm/sửa/xóa Model tháp, Thiết bị đo, Quạt, Bơm, Dịch vụ và Import file Data báo giá.xlsx.",
    },
    {
      key: "canManageUsers",
      label: "Quản lý Tài khoản & Phân quyền",
      desc: "Tạo tài khoản mới, cấp/thu hồi quyền hạn, đặt lại mật khẩu và khóa/mở khóa tài khoản.",
    },
    {
      key: "canViewAllQuotes",
      label: "Xem Báo giá của tất cả nhân viên",
      desc: "Nếu tắt, nhân viên chỉ nhìn thấy các báo giá do chính mình lập hoặc đứng tên phụ trách (PIC).",
    },
    {
      key: "canDeleteQuote",
      label: "Xóa mềm & Khôi phục / Hủy Báo giá",
      desc: "Cho phép xóa mềm báo giá đang soạn, khôi phục từ Thùng rác và hủy báo giá đã duyệt/đã gửi (kèm lý do).",
    },
    {
      key: "canExportExcel",
      label: "Xuất dữ liệu Bảng giá ra Excel (.xlsx)",
      desc: "Cho phép tải xuống file Excel danh mục gồm cả Giá Cost & Giá Cơ Bản.",
    },
  ];

  const ROLE_LABELS = {
    admin: "Admin / Giám Đốc",
    manager: "Quản lý Kinh doanh",
    sale: "Nhân viên Kinh doanh (Sale)",
    sale_own: "Sale (Chỉ xem BG cá nhân)",
  };

  const fmtVnd = (n) => {
    if (n === null || n === undefined || n === "" || isNaN(n)) return "—";
    return Math.round(Number(n))
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  };

  const fmtPdfNum = (n) => {
    if (n === null || n === undefined || n === "" || isNaN(n)) return "-";
    const val = Math.round(Number(n));
    if (val === 0) return "-";
    return val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };

  const esc = (s) => {
    if (s === null || s === undefined) return "";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  };

  const SVG_ICONS = {
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline>',
    send: '<line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>',
    mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline>',
    printer:
      '<polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>',
    trash:
      '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>',
    check: '<polyline points="20 6 9 17 4 12"></polyline>',
    checkCircle:
      '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>',
    x: '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>',
    xCircle:
      '<circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>',
    unlock:
      '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path>',
    alert:
      '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>',
    unlink:
      '<path d="M18.84 12.25l1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"></path><path d="M5.17 11.75l-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"></path><line x1="8" y1="2" x2="8" y2="5"></line><line x1="2" y1="8" x2="5" y2="8"></line><line x1="16" y1="19" x2="16" y2="22"></line><line x1="19" y1="16" x2="22" y2="16"></line>',
    sliders:
      '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line>',
    refresh:
      '<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>',
    download:
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line>',
    upload:
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line>',
    table:
      '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line>',
    clock:
      '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
    phone:
      '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>',
    zoom: '<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
    layers:
      '<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>',
    userPlus:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="20" y1="8" x2="20" y2="14"></line><line x1="23" y1="11" x2="17" y2="11"></line>',
  };

  function iconSvg(name, extraStyle = "") {
    const inner = SVG_ICONS[name] || SVG_ICONS.doc;
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"${extraStyle ? ` style="${extraStyle}"` : ""}>${inner}</svg>`;
  }

  // ===========================================================================
  // SHARED CONFIG, SPEC LEVEL (MÃ 11) & COMPONENT BREAKDOWN HELPERS (MÃ 03-05)
  // ===========================================================================
  function formatNumberDots(numStr) {
    const clean = String(numStr || "")
      .replace(/,/g, "")
      .trim();
    const n = Number(clean);
    if (!Number.isFinite(n)) return numStr;
    if (Math.abs(n) >= 1000 && Number.isInteger(n)) {
      return Math.round(n)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    }
    return String(numStr).trim();
  }

  function formatSpecForLevel(specText, level = "detailed") {
    const raw = String(specText || "").trim();
    if (!raw || level !== "basic") return raw;

    // Quạt hút: "2,100 CMH   750 Pa   1.5 Kw, 3phase ,380V,50Hz, 4P,IE3" -> "2.100 CMH, 750 Pa"
    const flowMatch = raw.match(/([\d.,]+)\s*(CMH|CMM|m³\/min|m3\/min)/i);
    const paMatch = raw.match(/([\d.,]+)\s*Pa\b/i);
    if (flowMatch && paMatch) {
      return `${formatNumberDots(flowMatch[1])} ${flowMatch[2].toUpperCase()}, ${formatNumberDots(paMatch[1])} Pa`;
    }

    // Bơm tuần hoàn: "385 L/min x 10 m x 2.2 kW" -> "385 L/min x 10 m"
    if (/L\/min/i.test(raw) && /\bkW\b/i.test(raw)) {
      return raw
        .replace(/\s*[x×]\s*[\d.,]+\s*kW\b[^,;)]*/gi, "")
        .replace(/\s*,\s*3\s*pha(se)?.*$/i, "")
        .trim();
    }

    // Tổng quát: ẩn thông số điện/động cơ chi tiết (kW, 3phase/3 pha, 380V, 50Hz, 4P, IE3...)
    const stripped = raw
      .replace(/\bMotor\s*[\d.,]+\s*kW\b/gi, "")
      .replace(/[\d.,]+\s*kW\b/gi, "")
      .replace(/\b[13]\s*pha(se)?\b/gi, "")
      .replace(/\b\d{3}\s*V\b/gi, "")
      .replace(/\b[56]0\s*Hz\b/gi, "")
      .replace(/\b[2468]P\b/g, "")
      .replace(/\bIE[1-4]\b/gi, "")
      .replace(/\(\s*[,·\s-]*\)/g, "")
      .replace(/[,·]+\s*[,·]+/g, ", ")
      .replace(/^[\s,·-]+|[\s,·-]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    return stripped || raw;
  }

  function getDefaultInstrumentsCatalog() {
    return (state.equipment || []).filter(
      (e) => e.category === "instrument" && e.is_default_included,
    );
  }

  function computeDefaultInstDeduction(excludedDefaultInsts = {}) {
    const defaults = getDefaultInstrumentsCatalog();
    let deductCost = 0;
    let deductBase = 0;
    const excludedNames = [];
    defaults.forEach((d) => {
      if (excludedDefaultInsts && excludedDefaultInsts[d.id]) {
        const qty = Math.max(1, Number(d.default_qty || 1));
        const base = Number(d.base_price || 0) * qty;
        const cost =
          d.cost_price !== null && d.cost_price !== undefined
            ? Number(d.cost_price) * qty
            : Math.round(base / 2);
        deductBase += base;
        deductCost += cost;
        excludedNames.push(d.name_vi);
      }
    });
    return {
      deductCost,
      deductBase,
      excludedNames,
      totalCount: defaults.length,
    };
  }

  function buildTowerComponentBreakdown(
    m,
    excludedComps = {},
    excludedDefaultInsts = {},
  ) {
    if (!m) return null;
    const instDed = computeDefaultInstDeduction(excludedDefaultInsts);
    const towerBaseFull = Number(m.tower_base || 0);
    const towerCostFull =
      m.tower_cost !== null && m.tower_cost !== undefined
        ? Number(m.tower_cost)
        : null;
    return {
      tower: {
        key: "tower",
        label: `Hệ tháp (${m.product_line} - M${m.model_code})`,
        shortLabel: "Hệ tháp",
        base: Math.max(0, towerBaseFull - instDed.deductBase),
        cost:
          towerCostFull !== null
            ? Math.max(0, towerCostFull - instDed.deductCost)
            : null,
        base_full: towerBaseFull,
        cost_full: towerCostFull,
        included: !excludedComps.tower,
      },
      fan: {
        key: "fan",
        label: `Quạt hút (${m.fan_model || ""})`,
        shortLabel: "Quạt hút",
        base: Number(m.fan_base || 0),
        cost:
          m.fan_cost !== null && m.fan_cost !== undefined
            ? Number(m.fan_cost)
            : null,
        included: !excludedComps.fan,
      },
      pump: {
        key: "pump",
        label: `Bơm tuần hoàn (${m.pump_model || ""})`,
        shortLabel: "Bơm tuần hoàn",
        base: Number(m.pump_base || 0),
        cost:
          m.pump_cost !== null && m.pump_cost !== undefined
            ? Number(m.pump_cost)
            : null,
        included: !excludedComps.pump,
      },
      panel: {
        key: "panel",
        label: "Tủ điện điều khiển",
        shortLabel: "Tủ điện",
        base: Number(m.panel_base || 0),
        cost:
          m.panel_cost !== null && m.panel_cost !== undefined
            ? Number(m.panel_cost)
            : null,
        included: !excludedComps.panel,
      },
      stage: {
        key: "stage",
        label: "Hệ sắt Stage & Ống khói",
        shortLabel: "Hệ sắt Stage",
        base: Number(m.stage_base || 0),
        cost:
          m.stage_cost !== null && m.stage_cost !== undefined
            ? Number(m.stage_cost)
            : null,
        included: !excludedComps.stage,
      },
    };
  }

  function buildTowerSubLinesFromModel(
    m,
    excludedComps = {},
    excludedDefaultInsts = {},
  ) {
    if (!m) return [];
    const defaults = getDefaultInstrumentsCatalog();
    const lines = [
      { text: "込む Bao gồm :", right_text: "", remark: "", is_header: true },
    ];
    if (!excludedComps.stage) {
      lines.push({
        text: `- Stage,Ladder, 煙thang,sàn thao tác, ống khói: ${m.specs?.stack_dim || "φ 350 x 850 H"}`,
        right_text: "",
        remark: "",
        component_key: "stage",
      });
    }
    if (!excludedComps.tower) {
      const keptInsts = defaults.filter((d) => !excludedDefaultInsts[d.id]);
      if (keptInsts.length > 0) {
        lines.push({
          text: "- 計装品Thiết bị đi kèm mặc định",
          right_text: "x 1 set",
          remark: "",
          component_key: "tower",
        });
        keptInsts.forEach((d) => {
          lines.push({
            text: `   + ${d.name_jp ? d.name_jp + " " : ""}${d.name_vi} (x${d.default_qty || 1} - đã gồm)`,
            right_text: "",
            remark: "",
            is_default_inst: true,
            default_inst_id: d.id,
            component_key: "tower",
          });
        });
      }
    }
    if (!excludedComps.fan) {
      lines.push({
        text: `- 排気ファンQuạt hút ${m.fan_model}`,
        right_text: "x 1 set",
        remark: "KYOWA",
        component_key: "fan",
      });
      lines.push({
        text: `   ${m.specs?.fan_spec || `${fmtVnd(m.flow_cmh)} CMH   ${m.fan_pressure_pa} Pa   ${m.motor_kw} Kw, 3phase ,380V,50Hz, 4P,IE3`}`,
        right_text: "",
        remark: "Motor Toshiba VN",
        is_spec_box: true,
        component_key: "fan",
      });
    }
    if (!excludedComps.pump) {
      lines.push({
        text: `- 循環ポンプ Bơm tuần hoàn   ${m.pump_model}`,
        right_text: "x 1 set",
        remark: "KYOWA JP",
        component_key: "pump",
      });
      lines.push({
        text: `   ${m.specs?.pump_spec || m.pump_model}`,
        right_text: "",
        remark: "",
        is_spec_box: true,
        component_key: "pump",
      });
    }
    if (!excludedComps.panel) {
      lines.push({
        text: "- 制御盤(INV)・配線Tủ điều khiển + Đấu dây 2m",
        right_text: "x 1 set",
        remark: "",
        component_key: "panel",
      });
    }
    return lines;
  }

  function hydrateTowerBundleBreakdown(it, q, sec) {
    if (!it || it.item_type !== "tower_bundle") return null;
    if (it.component_breakdown && typeof it.component_breakdown === "object") {
      return it.component_breakdown;
    }
    const refProd =
      it.model_ref?.product_line ||
      sec?.model_ref?.product_line ||
      q?.selected_product_line;
    const refCode =
      it.model_ref?.model_code ||
      sec?.model_ref?.model_code ||
      q?.selected_model_code;
    if (!refProd || !refCode) return null;
    const m = (state.models || []).find(
      (x) =>
        x.product_line === refProd && String(x.model_code) === String(refCode),
    );
    if (!m) return null;
    it.model_ref = {
      product_line: m.product_line,
      model_code: String(m.model_code),
    };
    it.component_breakdown = buildTowerComponentBreakdown(m);
    // Gắn component_key lên sub_lines cũ để khi xóa dòng con vẫn tự tính lại giá (Mã 04)
    (it.sub_lines || []).forEach((sl) => {
      if (sl.component_key) return;
      const txt = String(sl.text || "").toLowerCase();
      if (
        txt.includes("stage") ||
        txt.includes("ống khói") ||
        txt.includes("sàn thao tác")
      )
        sl.component_key = "stage";
      else if (
        txt.includes("quạt") ||
        txt.includes("排気ファン") ||
        (sl.is_spec_box && (txt.includes("cmh") || txt.includes("pa")))
      )
        sl.component_key = "fan";
      else if (
        txt.includes("bơm") ||
        txt.includes("循環ポンプ") ||
        (sl.is_spec_box && txt.includes("l/min"))
      )
        sl.component_key = "pump";
      else if (
        txt.includes("tủ điều khiển") ||
        txt.includes("tủ điện") ||
        txt.includes("制御盤")
      )
        sl.component_key = "panel";
    });
    return it.component_breakdown;
  }

  function recomputeTowerBundleFromBreakdown(it) {
    if (!it || !it.component_breakdown) return;
    let sumBase = 0;
    let sumCost = 0;
    let hasCost = false;
    Object.values(it.component_breakdown).forEach((comp) => {
      if (comp && comp.included !== false) {
        sumBase += Number(comp.base || 0);
        if (comp.cost !== null && comp.cost !== undefined) {
          sumCost += Number(comp.cost || 0);
          hasCost = true;
        }
      }
    });
    it.base_price = Math.max(0, Math.round(sumBase));
    if (hasCost) {
      it.cost_price = Math.max(0, Math.round(sumCost));
    }
    it._keepExactUnitPrice = false;
    it.unit_price = Math.max(
      0,
      Math.round(it.base_price * Number(it.adjustment ?? 1)),
    );
    it.total_price = Math.round(
      it.unit_price * Math.max(1, Number(it.quantity || 1)),
    );
  }

  function sectionHasTower(sec) {
    if (!sec) return false;
    if (sec.model_ref && sec.model_ref.model_code) return true;
    return (sec.items || []).some(
      (it) =>
        it.included !== false &&
        (it.item_type === "tower" || it.item_type === "tower_bundle"),
    );
  }

  function getSectionDefaultInstInfo(sec) {
    const defaults = getDefaultInstrumentsCatalog();
    const hasTower = sectionHasTower(sec);
    const excludedMap = sec?.excluded_default_insts || {};
    const optionCount = (sec?.items || []).filter(
      (it) =>
        it.included !== false &&
        (it.item_type === "option" || it.item_type === "instrument"),
    ).length;
    return {
      hasTower,
      defaults: defaults.map((d) => ({
        ...d,
        isIncluded: !excludedMap[d.id],
      })),
      optionCount,
    };
  }

  function computeF1Totals(cur) {
    if (!cur) {
      return {
        prodCost: 0,
        prodBase: 0,
        mgmtPct: 5,
        mgmtCost: 0,
        mgmtBase: 0,
        subtotalCost: 0,
        subtotalBase: 0,
        vatPct: 8,
        vatAmount: 0,
        totalAfterTax: 0,
        selectedCount: 0,
        instDeductCost: 0,
        instDeductBase: 0,
        breakdown: null,
      };
    }
    const excl = state.f1.excludedComponents || {};
    const exclInsts = state.f1.excludedDefaultInsts || {};
    const instDed = excl.tower
      ? { deductCost: 0, deductBase: 0 }
      : computeDefaultInstDeduction(exclInsts);
    const breakdown = buildTowerComponentBreakdown(cur, excl, exclInsts);

    let prodCost = 0;
    let prodBase = 0;
    let selectedCount = 0;
    ["tower", "fan", "pump", "panel", "stage"].forEach((k) => {
      const c = breakdown[k];
      if (c && c.included) {
        selectedCount++;
        prodBase += Number(c.base || 0);
        if (c.cost !== null && c.cost !== undefined) {
          prodCost += Number(c.cost || 0);
        }
      }
    });

    const mgmtPct = Math.min(
      100,
      Math.max(0, Number(state.f1.mgmtFeePercent ?? 5)),
    );
    const mgmtBase = Math.round(prodBase * (mgmtPct / 100));
    const mgmtCost = Math.round(prodCost * (mgmtPct / 100));
    const subtotalBase = prodBase + mgmtBase;
    const subtotalCost = prodCost + mgmtCost;
    const vatPct = Math.min(100, Math.max(0, Number(state.f1.vatPercent ?? 8)));
    const vatAmount = Math.round(subtotalBase * (vatPct / 100));
    const totalAfterTax = subtotalBase + vatAmount;

    return {
      prodCost,
      prodBase,
      mgmtPct,
      mgmtCost,
      mgmtBase,
      subtotalCost,
      subtotalBase,
      vatPct,
      vatAmount,
      totalAfterTax,
      selectedCount,
      instDeductCost: instDed.deductCost,
      instDeductBase: instDed.deductBase,
      breakdown,
    };
  }

  function toast(msg) {
    const c = document.getElementById("toastContainer");
    if (!c) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  async function api(path, options = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...(state.authToken
        ? { Authorization: `Bearer ${state.authToken}` }
        : {}),
      ...(options.headers || {}),
    };
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !path.includes("/api/auth/login")) {
      showLoginScreen();
      throw new Error(data.error || "Vui lòng đăng nhập.");
    }
    if (!res.ok) {
      const err = new Error(data.error || `Lỗi HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ===========================================================================
  // AUTHENTICATION & LOGIN FLOW
  // ===========================================================================
  async function init() {
    if (!state.authToken) {
      showLoginScreen();
      return;
    }
    try {
      await loadBootstrap();
      hideLoginScreen();
      if (state.quotations.length > 0 && !state.activeQuote) {
        state.activeQuote = JSON.parse(JSON.stringify(state.quotations[0]));
        markActiveQuoteClean();
      }
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();
      startNotifPolling();
    } catch (err) {
      console.warn("Session invalid or expired:", err.message);
      showLoginScreen();
    }
  }

  function showLoginScreen(errorMsg = "") {
    const overlay = document.getElementById("loginOverlay");
    if (overlay) overlay.classList.remove("hidden");
    const errBox = document.getElementById("loginErrorBox");
    if (errBox) {
      if (errorMsg) {
        errBox.textContent = errorMsg;
        errBox.classList.remove("hidden");
      } else {
        errBox.classList.add("hidden");
      }
    }
  }

  function hideLoginScreen() {
    document.getElementById("loginOverlay")?.classList.add("hidden");
  }

  function toggleLoginPassVisibility() {
    const inp = document.getElementById("loginPassword");
    const btn = document.getElementById("loginPassToggleBtn");
    if (!inp) return;
    const isPass = inp.type === "password";
    inp.type = isPass ? "text" : "password";
    if (btn) btn.textContent = isPass ? "Ẩn" : "Hiện";
  }

  async function submitLogin(e) {
    if (e) e.preventDefault();
    const username = document.getElementById("loginUsername")?.value.trim();
    const password = document.getElementById("loginPassword")?.value || "";
    await performLogin(username, password);
  }

  async function performLogin(username, password) {
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      state.authToken = data.token;
      localStorage.setItem("kkvn_auth_token", data.token);
      state.currentUser = data.user;
      state.permissions = data.permissions;

      hideLoginScreen();
      await loadBootstrap();
      if (state.quotations.length > 0) {
        state.activeQuote = JSON.parse(JSON.stringify(state.quotations[0]));
        markActiveQuoteClean();
      }
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();
      startNotifPolling();
      toast(
        `Xin chào ${state.currentUser.full_name} (${ROLE_LABELS[state.currentUser.role] || state.currentUser.role})!`,
      );
    } catch (err) {
      showLoginScreen(err.message);
    }
  }

  async function logout() {
    try {
      if (state.authToken) {
        await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      }
    } finally {
      stopNotifPolling();
      state.authToken = "";
      state.currentUser = null;
      state.notifications = [];
      state.unreadNotifications = 0;
      state.lastSeenNotifId = 0;
      state.lastQuotesFingerprint = "";
      markActiveQuoteClean();
      localStorage.removeItem("kkvn_auth_token");
      showLoginScreen();
      toast("Đã đăng xuất khỏi hệ thống.");
    }
  }

  function openChangePasswordModal() {
    document.getElementById("cpCurrent").value = "";
    document.getElementById("cpNew").value = "";
    document.getElementById("cpConfirm").value = "";
    document.getElementById("changePassModal")?.classList.remove("hidden");
  }

  function closeChangePasswordModal() {
    document.getElementById("changePassModal")?.classList.add("hidden");
  }

  async function submitChangePassword(e) {
    e.preventDefault();
    const currentPassword = document.getElementById("cpCurrent").value;
    const newPassword = document.getElementById("cpNew").value;
    const confirmPassword = document.getElementById("cpConfirm").value;

    if (newPassword !== confirmPassword) {
      toast("Mật khẩu mới và xác nhận mật khẩu không khớp!");
      return;
    }
    try {
      await api("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      closeChangePasswordModal();
      toast("Đã đổi mật khẩu thành công!");
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  // ===========================================================================
  // BOOTSTRAP & HEADER SYNC
  // ===========================================================================
  async function loadBootstrap() {
    const data = await api("/api/bootstrap");
    state.currentUser = data.currentUser;
    state.permissions = data.permissions;
    state.users = data.users || [];
    state.models = data.tower_models || [];
    state.equipment = data.equipment_catalog || [];
    state.quotations = data.quotations || [];
    state.deletedQuotations = data.deleted_quotations || [];
    state.notifications = data.notifications || [];
    state.unreadNotifications = Number(data.unread_notifications || 0);
    if (state.notifications.length > 0 && state.lastSeenNotifId === 0) {
      state.lastSeenNotifId = state.notifications[0].id;
    }
    renderNotifications();

    // Update Header user info & Dropdown menu
    const u = state.currentUser;
    if (u) {
      const avatar = document.getElementById("headerAvatar");
      if (avatar)
        avatar.textContent = (u.full_name || u.username || "U")
          .trim()
          .charAt(0)
          .toUpperCase();
      const nameEl = document.getElementById("headerUserName");
      if (nameEl) nameEl.textContent = u.full_name;
      const badge = document.getElementById("roleBadge");
      if (badge) {
        const rClass =
          u.role === "admin"
            ? "admin"
            : u.role === "manager"
              ? "manager"
              : "sale";
        badge.className = `role-badge ${rClass}`;
        badge.textContent =
          u.role === "admin"
            ? "ADMIN"
            : u.role === "manager"
              ? "QUẢN LÝ"
              : "SALE";
      }

      const permChip = document.getElementById("permHeaderChip");
      if (permChip) {
        permChip.innerHTML = state.permissions.canViewCost
          ? `${iconSvg("checkCircle")} Xem Giá Cost & Duyệt BG`
          : `${iconSvg("lock")} Chế độ Sale: Ẩn Giá Cost`;
      }

      const ddName = document.getElementById("dropdownFullName");
      if (ddName) ddName.textContent = `${u.full_name} (@${u.username})`;
      const ddTitle = document.getElementById("dropdownUserTitle");
      if (ddTitle)
        ddTitle.textContent = `${u.title_vi || "Nhân viên"} · ${u.phone || ""}`;
      const ddPerm = document.getElementById("dropdownPermHint");
      if (ddPerm) {
        const activePerms = [];
        if (state.permissions.canViewCost) activePerms.push("Xem Cost");
        if (state.permissions.canApproveQuote) activePerms.push("Duyệt BG");
        if (state.permissions.canManageCatalog)
          activePerms.push("Sửa Danh mục");
        if (state.permissions.canManageUsers) activePerms.push("QL Tài khoản");
        ddPerm.textContent =
          activePerms.length > 0
            ? `Quyền: ${activePerms.join(" · ")}`
            : "Quyền: Lập & Xuất Báo Giá (Ẩn Giá Cost)";
      }
    }

    document.getElementById("quotesCountBadge").textContent =
      state.quotations.length;
    document.getElementById("modelsCountBadge").textContent =
      state.models.length;
    document.getElementById("usersCountBadge").textContent = state.users.length;

    if (state.activeQuote && state.activeQuote.id) {
      const refreshed =
        state.quotations.find((q) => q.id === state.activeQuote.id) ||
        state.deletedQuotations.find((q) => q.id === state.activeQuote.id);
      if (refreshed) {
        state.activeQuote = JSON.parse(JSON.stringify(refreshed));
      } else if (state.quotations.length > 0) {
        state.activeQuote = JSON.parse(JSON.stringify(state.quotations[0]));
      }
    }
    updateActiveQuoteBadge();
  }

  function updateActiveQuoteBadge() {
    const b = document.getElementById("activeQuoteBadge");
    if (b && state.activeQuote) {
      b.textContent = state.activeQuote.quote_number || "Mới";
    }
  }

  function showTab(tabName) {
    state.activeTab = tabName;
    ["flow1", "flow2", "print", "quotes", "catalog", "users"].forEach((t) => {
      document
        .getElementById(`view-${t}`)
        ?.classList.toggle("hidden", t !== tabName);
      document
        .getElementById(`tabBtn-${t}`)
        ?.classList.toggle("active", t === tabName);
    });
    if (tabName === "flow1") renderFlow1();
    if (tabName === "flow2") renderFlow2();
    if (tabName === "print") renderPrintView();
    if (tabName === "quotes") renderQuotesList();
    if (tabName === "catalog") renderCatalogView();
    if (tabName === "users") loadAndRenderUsersTab();
  }

  function renderAll() {
    renderFlow1();
    renderFlow2();
    renderPrintView();
    renderQuotesList();
    renderCatalogView();
    if (state.activeTab === "users") {
      loadAndRenderUsersTab();
    }
  }

  // ===========================================================================
  // TAB 1: FLOW 1 – BÁO GIÁ CƠ BẢN (QUICK CONFIGURATOR)
  // ===========================================================================
  function getSelectedF1Model() {
    const list = state.models.filter(
      (m) => m.product_line === state.f1.productLine,
    );
    return (
      list.find((m) => String(m.model_code) === String(state.f1.modelCode)) ||
      list[0] ||
      state.models[0]
    );
  }

  function buildF1RecommendedHtml() {
    const reqFlow = parseFloat(state.f1.flowSearch);
    if (isNaN(reqFlow) || reqFlow <= 0) return "";
    const productLines = [...new Set(state.models.map((m) => m.product_line))];
    const recommendedModels = [];
    productLines.forEach((pl) => {
      const match = state.models
        .filter((m) => m.product_line === pl && m.flow_rate >= reqFlow)
        .sort((a, b) => a.flow_rate - b.flow_rate)[0];
      if (match) recommendedModels.push(match);
    });
    if (recommendedModels.length === 0) {
      return `
        <div class="alert-box alert-warn">
          <strong>Không tìm thấy Model tiêu chuẩn có lưu lượng ≥ ${reqFlow} m³/min (${fmtVnd(reqFlow * 60)} CMH).</strong>
        </div>
      `;
    }
    return `
      <div class="alert-box alert-info">
        <strong>Gợi ý Model đáp ứng lưu lượng ≥ ${reqFlow} m³/min (${fmtVnd(reqFlow * 60)} CMH):</strong>
        <div class="row" style="margin-top:6px;">
          ${recommendedModels
            .map(
              (rm) => `
            <button class="btn btn-sm" onclick="App.selectRecommendedModel('${esc(rm.product_line)}', '${esc(rm.model_code)}')">
              <strong>${esc(rm.product_line)} - Model ${esc(rm.model_code)}</strong> (${rm.flow_rate} m³/min) · ${fmtVnd(rm.total_base)} đ
            </button>
          `,
            )
            .join("")}
        </div>
      </div>
    `;
  }

  function renderFlow1() {
    const container = document.getElementById("view-flow1");
    if (!container) return;

    const productLines = [...new Set(state.models.map((m) => m.product_line))];
    if (
      !productLines.includes(state.f1.productLine) &&
      productLines.length > 0
    ) {
      state.f1.productLine = productLines[0];
    }
    const modelsInLine = state.models.filter(
      (m) => m.product_line === state.f1.productLine,
    );
    const cur = getSelectedF1Model();
    if (cur) state.f1.modelCode = String(cur.model_code);

    const showCost = state.permissions.canViewCost;
    const defaultInstruments = getDefaultInstrumentsCatalog();
    const specLevel = state.f1.specDetailLevel || "basic";
    const excl = state.f1.excludedComponents || {};
    const exclInsts = state.f1.excludedDefaultInsts || {};
    const f1Calc = computeF1Totals(cur);
    const anyExcluded =
      Object.values(excl).some(Boolean) ||
      Object.values(exclInsts).some(Boolean);

    const fanDetailText = cur
      ? specLevel === "basic"
        ? `Model ${cur.fan_model} · ${fmtVnd(cur.flow_cmh)} CMH, ${fmtVnd(cur.fan_pressure_pa)} Pa`
        : `Model ${cur.fan_model} · ${fmtVnd(cur.flow_cmh)} CMH, ${fmtVnd(cur.fan_pressure_pa)} Pa · Motor ${cur.motor_kw} kW (3phase, 380V, 50Hz, 4P, IE3)`
      : "";
    const pumpSpecText = cur
      ? formatSpecForLevel(
          cur.specs?.pump_spec || cur.pump_model || "",
          specLevel,
        )
      : "";

    const coreLines = cur
      ? [
          {
            key: "tower",
            name: "1. Hệ tháp xử lý khí (FRP)",
            detail: `Dòng ${cur.product_line} – Model ${cur.model_code} · Lưu lượng ${cur.flow_rate} m³/min (${fmtVnd(cur.flow_cmh)} CMH)${cur.specs?.tower_dim ? ` · KT tham khảo: ${cur.specs.tower_dim} (FRP)` : ""}${f1Calc.instDeductBase > 0 && !excl.tower ? ` · [Đã trừ TB đo bỏ chọn: -${fmtVnd(f1Calc.instDeductBase)} đ]` : ""}`,
            cost: f1Calc.breakdown.tower.cost,
            base: f1Calc.breakdown.tower.base,
            included: !excl.tower,
          },
          {
            key: "fan",
            name: "2. Quạt hút (Exhaust Fan)",
            detail: fanDetailText,
            cost: cur.fan_cost,
            base: cur.fan_base,
            included: !excl.fan,
          },
          {
            key: "pump",
            name: "3. Bơm tuần hoàn (Circulation Pump)",
            detail: `Model ${cur.pump_model}${pumpSpecText && pumpSpecText !== cur.pump_model ? ` (${pumpSpecText})` : ""}`,
            cost: cur.pump_cost,
            base: cur.pump_base,
            included: !excl.pump,
          },
          {
            key: "panel",
            name: "4. Tủ điện (Control Panel)",
            detail: "Tủ điều khiển tiêu chuẩn, đấu dây",
            cost: cur.panel_cost,
            base: cur.panel_base,
            included: !excl.panel,
          },
          {
            key: "stage",
            name: "5. Hệ sắt Stage",
            detail: `Stage, ladder (cầu thang), sàn thao tác, ống khói (${cur.specs?.stack_dim || ""})`,
            cost: cur.stage_cost,
            base: cur.stage_base,
            included: !excl.stage,
          },
        ]
      : [];

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Tra Cứu Cấu Hình & Báo Giá Cơ Bản</h2>
          <div class="row">
            <button class="btn btn-primary" onclick="App.startDetailedFromF1('basic_quote')" title="Tạo Báo giá căn bản: gửi khách ngay không cần duyệt, mộc nhỏ, chữ ký người lập, không watermark">
              ${iconSvg("doc")} Tạo Báo Giá Căn Bản →
            </button>
            <button class="btn btn-navy" onclick="App.startDetailedFromF1('tower_bundle')" title="Tạo Báo giá chính thức (Gộp 1 Set) — cần Giám đốc duyệt trước khi xuất">
              Báo Giá Chính Thức (Gộp 1 Set) →
            </button>
            <button class="btn" onclick="App.startDetailedFromF1('itemized')" title="Tạo Báo giá chính thức (Tách rời từng hạng mục) — cần Giám đốc duyệt trước khi xuất">
              Báo Giá Chính Thức (Tách rời) →
            </button>
          </div>
        </div>

        <div class="grid-4" style="margin-bottom: 12px;">
          <label class="field">
            1. Chọn Dòng sản phẩm (Tháp)
            <select onchange="App.setF1Product(this.value)">
              ${productLines.map((p) => `<option value="${esc(p)}" ${p === state.f1.productLine ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
          </label>

          <label class="field">
            2. Chọn Model thuộc dòng ${esc(state.f1.productLine)}
            <select onchange="App.setF1Model(this.value)">
              ${modelsInLine.map((m) => `<option value="${esc(m.model_code)}" ${String(m.model_code) === String(state.f1.modelCode) ? "selected" : ""}>Model ${esc(m.model_code)} · Lưu lượng ${m.flow_rate} m³/min (${fmtVnd(m.flow_cmh)} CMH)</option>`).join("")}
            </select>
          </label>

          <label class="field">
            Lưu lượng cần xử lý (m³/min)
            <input type="number" id="f1FlowSearchInput" placeholder="VD: 55 hoặc 130..." value="${esc(state.f1.flowSearch)}" oninput="App.setF1FlowSearch(this.value)">
          </label>

          <label class="field">
            Tên dự án / Khách hàng
            <input type="text" placeholder="VD: Murata - Biên Hòa" value="${esc(state.f1.projectName)}" oninput="App.setF1Project(this.value)">
          </label>
        </div>

        <div id="f1RecommendedBox">${buildF1RecommendedHtml()}</div>

        ${
          cur
            ? `
          <div class="cfg-toolbar-bar">
            <div class="cfg-pill-group">
              <span class="cfg-pill-label">Thông số:</span>
              <button type="button" class="btn btn-sm ${specLevel === "basic" ? "btn-navy" : ""}" onclick="App.setF1SpecLevel('basic')" title="Ẩn thông số điện chi tiết (kW, 3 pha, 380V, 50Hz, 4P, IE3)">
                Gọn
              </button>
              <button type="button" class="btn btn-sm ${specLevel === "detailed" ? "btn-navy" : ""}" onclick="App.setF1SpecLevel('detailed')" title="Hiển thị đầy đủ thông số kỹ thuật gốc">
                Đầy đủ
              </button>
            </div>

            <div class="cfg-pill-group">
              <span class="cfg-pill-label">Phí QL & Thiết kế:</span>
              <input type="number" class="num" min="0" max="100" step="0.5"
                     style="width:58px;padding:3px 6px;font-weight:700;"
                     value="${f1Calc.mgmtPct}"
                     onchange="App.setF1MgmtPercent(this.value)">
              <span style="font-size:12px;font-weight:700;color:var(--navy);">%</span>
              <span style="margin:0 6px;color:#cbd5e1;">|</span>
              <span class="cfg-pill-label">VAT:</span>
              ${[0, 5, 8, 10]
                .map(
                  (vp) => `
                <button type="button" class="btn btn-sm ${Number(f1Calc.vatPct) === vp ? "btn-navy" : ""}"
                        style="padding:2px 7px;font-size:11.5px;"
                        onclick="App.setF1VatPercent(${vp})">${vp}%</button>
              `,
                )
                .join("")}
            </div>

            ${
              anyExcluded
                ? `
              <button type="button" class="btn btn-sm" style="border-color:var(--green);color:var(--green);" onclick="App.resetF1Components()">
                ↺ Khôi phục đủ các hạng mục
              </button>
            `
                : `
              <span style="font-size:11.5px;color:var(--muted);"></span>
            `
            }
          </div>

          <div class="kpi-grid">
            <div class="kpi-box">
              <div class="kpi-label">Cấu hình đang chọn (${f1Calc.selectedCount}/5 hạng mục)</div>
              <div class="kpi-val">${esc(cur.product_line)} – Model ${esc(cur.model_code)}</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">Lưu lượng thiết kế</div>
              <div class="kpi-val">${cur.flow_rate} m³/min <small style="font-weight:600;color:#555">(${fmtVnd(cur.flow_cmh)} CMH)</small></div>
            </div>
            ${
              showCost
                ? `
              <div class="kpi-box amber">
                <div class="kpi-label">Tổng Giá Cost Nội Bộ ${anyExcluded ? "(Đã trừ bỏ)" : ""}</div>
                <div class="kpi-val">${fmtVnd(f1Calc.subtotalCost)} VND</div>
              </div>
            `
                : ""
            }
            <div class="kpi-box green">
              <div class="kpi-label">Tổng Báo Giá Cơ Bản ${f1Calc.vatPct > 0 ? `(Trước VAT / Sau VAT ${f1Calc.vatPct}%)` : "(Chưa VAT)"}</div>
              <div class="kpi-val">${fmtVnd(f1Calc.subtotalBase)} VND</div>
              ${f1Calc.vatPct > 0 ? `<div style="font-size:12px;color:#166534;font-weight:600;margin-top:2px;">Sau VAT ${f1Calc.vatPct}%: ${fmtVnd(f1Calc.totalAfterTax)} VND</div>` : ""}
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="c" style="width:46px;" title="Tích chọn để đưa vào báo giá; bỏ tích để trừ đúng giá thành phần từ Data báo giá.xlsx">Chọn</th>
                  <th style="width: 23%; min-width: 170px;">Hạng mục cấu hình</th>
                  <th style="min-width: 240px;">Thông số kỹ thuật (${specLevel === "basic" ? "Gọn" : "Đầy đủ"})</th>
                  ${showCost ? '<th class="r cost-col" style="width: 15%;">Giá Cost nội bộ (VND)</th>' : ""}
                  <th class="r" style="width: 17%;">Giá báo cơ bản (VND)</th>
                </tr>
              </thead>
              <tbody>
                ${coreLines
                  .map(
                    (l) => `
                  <tr class="${l.included ? "" : "row-excluded"}">
                    <td class="c">
                      <input type="checkbox" ${l.included ? "checked" : ""}
                             style="width:16px;height:16px;cursor:pointer;"
                             onchange="App.toggleF1Component('${l.key}', this.checked)">
                    </td>
                    <td>
                      <strong class="excl-strike">${esc(l.name)}</strong>
                      ${!l.included ? `<div style="margin-top:2px;"><span class="tag-excluded">-${fmtVnd(l.base)} đ</span></div>` : ""}
                    </td>
                    <td class="excl-strike">${esc(l.detail)}</td>
                    ${showCost ? `<td class="r cost-col">${l.included ? fmtVnd(l.cost) : "0"}</td>` : ""}
                    <td class="r"><strong>${l.included ? fmtVnd(l.base) : "0"}</strong></td>
                  </tr>
                `,
                  )
                  .join("")}
                <tr class="sub-row">
                  <td colspan="3">Thiết bị sản xuất đã chọn (${f1Calc.selectedCount}/5 hạng mục)</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(f1Calc.prodCost)}</td>` : ""}
                  <td class="r">${fmtVnd(f1Calc.prodBase)}</td>
                </tr>
                <tr>
                  <td class="c">${iconSvg("check", "color:var(--green)")}</td>
                  <td><strong>6. Chi phí quản lý, thiết kế, vận hành</strong></td>
                  <td>Chi phí quản lý dự án, bản vẽ thiết kế & vận hành thử</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(f1Calc.mgmtCost)}</td>` : ""}
                  <td class="r"><strong>${fmtVnd(f1Calc.mgmtBase)}</strong></td>
                </tr>
                <tr class="total-row">
                  <td colspan="3">TỔNG BÁO GIÁ CƠ BẢN TRƯỚC THUẾ (Thiết bị đã chọn + Chi phí quản lý, thiết kế, vận hành)</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(f1Calc.subtotalCost)}</td>` : ""}
                  <td class="r">${fmtVnd(f1Calc.subtotalBase)}</td>
                </tr>
                <tr>
                  <td colspan="3" class="r"><strong>Thuế GTGT (VAT ${f1Calc.vatPct}%)</strong></td>
                  ${showCost ? '<td class="r cost-col">—</td>' : ""}
                  <td class="r"><strong>${fmtVnd(f1Calc.vatAmount)}</strong></td>
                </tr>
                <tr class="sub-row" style="background:#dcfce7;">
                  <td colspan="3" class="r"><strong>TỔNG CỘNG SAU THUẾ (After TAX)</strong></td>
                  ${showCost ? '<td class="r cost-col">—</td>' : ""}
                  <td class="r" style="color:var(--green-dark);font-size:14.5px;"><strong>${fmtVnd(f1Calc.totalAfterTax)} VND</strong></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="alert-box alert-warn" style="margin-top: 12px; margin-bottom: 0;">
            <strong>* Phạm vi thiết bị mặc định & Ghi chú gửi khách hàng:</strong>
            <div style="margin-top:6px;">
              <div style="margin-bottom:6px;">
                <strong>Thiết bị đo đi kèm mặc định trong Hệ tháp</strong>
                <span style="font-size:11.5px;color:#78350f;">(Đã gồm trong giá Hệ tháp; bỏ tích nếu muốn trừ đúng giá danh mục Sheet 3):</span>
              </div>
              <div>
                ${defaultInstruments
                  .map((d) => {
                    const isOn = !excl.tower && !exclInsts[d.id];
                    return `
                    <label class="inst-toggle-chip ${isOn ? "" : "is-off"}" title="Giá gốc Sheet 3: ${fmtVnd(d.base_price)} đ / ${d.unit}">
                      <input type="checkbox" ${isOn ? "checked" : ""} ${excl.tower ? "disabled" : ""}
                             onchange="App.toggleF1DefaultInst(${d.id}, this.checked)">
                      ${esc(d.name_vi)} x ${d.default_qty}
                      <span style="font-size:10.5px;opacity:0.8;">(${fmtVnd(d.base_price)} đ)</span>
                    </label>
                  `;
                  })
                  .join("")}
              </div>
            </div>
            <div style="margin-top:10px;padding-top:8px;border-top:1px dashed #fcd34d;">
              <label class="field">
                Ghi chú Lắp đặt & Vận chuyển cho Báo giá cơ bản (mặc định chưa gồm, có thể sửa theo trường hợp):
                <div class="note-preset-row">
                  <button type="button" class="btn btn-sm" onclick="App.applyF1NotePreset('none')">Chưa gồm lắp đặt & vận chuyển</button>
                  <button type="button" class="btn btn-sm" onclick="App.applyF1NotePreset('ship_only')">Đã gồm vận chuyển, chưa lắp đặt</button>
                  <button type="button" class="btn btn-sm" onclick="App.applyF1NotePreset('both')">Đã gồm cả vận chuyển & lắp đặt</button>
                </div>
                <input type="text" value="${esc(state.f1.noteInstallTrans || "")}"
                       oninput="App.setF1NoteInstallTrans(this.value)"
                       placeholder="Giá trên chưa bao gồm chi phí lắp đặt và vận chuyển.">
              </label>
            </div>
          </div>
        `
            : ""
        }
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Bảng Đối Chiếu Toàn Bộ Model Thuộc Dòng ${esc(state.f1.productLine)} (${modelsInLine.length} model)</h3>
          <span style="font-size:12px;color:var(--muted)">Nhấn vào một dòng bất kỳ để chọn nhanh model đó</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="min-width: 90px;">Model</th>
                <th class="r">Lưu lượng (m³/min)</th>
                <th class="r">Hệ tháp</th>
                <th style="min-width: 140px;">Quạt (${specLevel === "basic" ? "Lưu lượng / Áp suất" : "Motor / Pa"})</th>
                <th class="r">Giá Quạt</th>
                <th style="min-width: 130px;">Dòng Bơm</th>
                <th class="r">Giá Bơm</th>
                <th class="r">Tủ điện</th>
                <th class="r">Hệ sắt Stage</th>
                <th class="r">QL & Thiết kế</th>
                ${showCost ? '<th class="r cost-col">Tổng Cost</th>' : ""}
                <th class="r">Tổng Giá Cơ Bản</th>
              </tr>
            </thead>
            <tbody>
              ${modelsInLine
                .map(
                  (m) => `
                <tr class="clickable-row ${String(m.model_code) === String(state.f1.modelCode) ? "selected-row" : ""}"
                    onclick="App.setF1Model('${esc(m.model_code)}')">
                  <td><strong>Model ${esc(m.model_code)}</strong></td>
                  <td class="r">${m.flow_rate}</td>
                  <td class="r">${fmtVnd(m.tower_base)}</td>
                  <td>${
                    specLevel === "basic"
                      ? `${esc(m.fan_model)} (${fmtVnd(m.flow_cmh)} CMH, ${fmtVnd(m.fan_pressure_pa)} Pa)`
                      : `${esc(m.fan_model)} (${m.motor_kw}kW, ${m.fan_pressure_pa}Pa)`
                  }</td>
                  <td class="r">${fmtVnd(m.fan_base)}</td>
                  <td>${esc(m.pump_model)}</td>
                  <td class="r">${fmtVnd(m.pump_base)}</td>
                  <td class="r">${fmtVnd(m.panel_base)}</td>
                  <td class="r">${fmtVnd(m.stage_base)}</td>
                  <td class="r">${fmtVnd(m.mgmt_base)}</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(m.total_cost)}</td>` : ""}
                  <td class="r"><strong>${fmtVnd(m.total_base)}</strong></td>
                </tr>
              `,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function toggleF1Component(key, checked) {
    state.f1.excludedComponents = state.f1.excludedComponents || {};
    state.f1.excludedComponents[key] = !checked;
    renderFlow1();
  }

  function toggleF1DefaultInst(eqId, checked) {
    state.f1.excludedDefaultInsts = state.f1.excludedDefaultInsts || {};
    state.f1.excludedDefaultInsts[eqId] = !checked;
    renderFlow1();
  }

  function resetF1Components() {
    state.f1.excludedComponents = {};
    state.f1.excludedDefaultInsts = {};
    renderFlow1();
    toast("Đã khôi phục đủ 5 hạng mục & 4 thiết bị đo mặc định!");
  }

  function setF1SpecLevel(level) {
    state.f1.specDetailLevel = level === "detailed" ? "detailed" : "basic";
    renderFlow1();
  }

  function setF1MgmtPercent(val) {
    const n = Math.min(100, Math.max(0, Number(val || 0)));
    state.f1.mgmtFeePercent = Number.isFinite(n) ? n : 5;
    renderFlow1();
  }

  function setF1VatPercent(val) {
    const n = Math.min(100, Math.max(0, Number(val || 0)));
    state.f1.vatPercent = Number.isFinite(n) ? n : 8;
    renderFlow1();
  }

  function setF1NoteInstallTrans(val) {
    state.f1.noteInstallTrans = val;
  }

  function applyF1NotePreset(preset) {
    if (preset === "none") {
      state.f1.noteInstallTrans =
        "Giá trên chưa bao gồm chi phí lắp đặt và vận chuyển.";
    } else if (preset === "ship_only") {
      state.f1.noteInstallTrans =
        "Giá trên đã bao gồm chi phí vận chuyển, chưa bao gồm chi phí lắp đặt tại công trình.";
    } else if (preset === "both") {
      state.f1.noteInstallTrans =
        "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ. BG trên chưa bao gồm phí nâng hạ và cẩu đưa vào vị trí lắp đặt.";
    }
    renderFlow1();
  }

  function setF1Product(prod) {
    const prevModel = getSelectedF1Model();
    const prevFlow = prevModel ? Number(prevModel.flow_rate) : null;
    const prevCode = state.f1.modelCode;

    state.f1.productLine = prod;
    const modelsInNewProd = state.models.filter((m) => m.product_line === prod);

    // Ưu tiên giữ lại model có cùng Lưu lượng (flow_rate) đã chọn trước đó nếu dòng sản phẩm mới có mức lưu lượng này
    const sameFlowModel =
      prevFlow !== null && !Number.isNaN(prevFlow)
        ? modelsInNewProd.find((m) => Number(m.flow_rate) === prevFlow)
        : null;
    const sameCodeModel = modelsInNewProd.find(
      (m) => String(m.model_code) === String(prevCode),
    );
    const targetModel = sameFlowModel || sameCodeModel || modelsInNewProd[0];

    if (targetModel) {
      state.f1.modelCode = String(targetModel.model_code);
    }
    renderFlow1();
  }

  function setF1Model(code) {
    state.f1.modelCode = String(code);
    renderFlow1();
  }

  function setF1FlowSearch(val) {
    state.f1.flowSearch = val;
    const recBox = document.getElementById("f1RecommendedBox");
    if (recBox) {
      recBox.innerHTML = buildF1RecommendedHtml();
    } else {
      renderFlow1();
    }
  }

  function setF1Project(val) {
    state.f1.projectName = val;
  }

  function selectRecommendedModel(prod, code) {
    state.f1.productLine = prod;
    state.f1.modelCode = String(code);
    renderFlow1();
  }

  function buildItemsForTowerModel(
    m,
    insertMode = "itemized",
    excludedComps = {},
    excludedDefaultInsts = {},
    idPrefix = "",
  ) {
    const pfx = idPrefix || "t" + Date.now();
    const prodSlug = m.product_line.replace(/\s+/g, "-").replace(/L$/, "");
    const towerTitleCode = `${prodSlug.split("-")[0]}-${m.model_code}-${prodSlug.split("-")[1] || "1.0"}`;
    const breakdown = buildTowerComponentBreakdown(
      m,
      excludedComps,
      excludedDefaultInsts,
    );

    if (insertMode === "tower_bundle") {
      let sumBase = 0;
      let sumCost = 0;
      let hasCost = false;
      Object.values(breakdown).forEach((c) => {
        if (c.included) {
          sumBase += Number(c.base || 0);
          if (c.cost !== null && c.cost !== undefined) {
            sumCost += Number(c.cost || 0);
            hasCost = true;
          }
        }
      });
      return [
        {
          id: `${pfx}-bundle`,
          stt: "1",
          item_type: "tower_bundle",
          included: true,
          merge_group: "",
          model_ref: {
            product_line: m.product_line,
            model_code: String(m.model_code),
          },
          component_breakdown: breakdown,
          name_jp: "洗浄塔",
          name_vi: `Tháp xử lý   ${towerTitleCode}   ${m.specs?.tower_dim || ""}   (FRP)`,
          specs_text: "",
          unit: "Set/Bộ",
          quantity: 1,
          cost_price: hasCost ? sumCost : null,
          base_price: sumBase,
          adjustment: 1,
          unit_price: sumBase,
          total_price: sumBase,
          remark: "KYOWA VN",
          sub_lines: buildTowerSubLinesFromModel(
            m,
            excludedComps,
            excludedDefaultInsts,
          ),
        },
      ];
    }

    const defaults = getDefaultInstrumentsCatalog();
    const keptDefaults = defaults.filter((d) => !excludedDefaultInsts[d.id]);
    const instNote =
      keptDefaults.length > 0
        ? `Đã gồm: ${keptDefaults.map((d) => `${d.name_vi} x${d.default_qty || 1}`).join(", ")}`
        : "Không bao gồm thiết bị đo mặc định";

    return [
      {
        id: `${pfx}-tower`,
        stt: "1",
        item_type: "tower",
        included: !excludedComps.tower,
        merge_group: "",
        model_ref: {
          product_line: m.product_line,
          model_code: String(m.model_code),
        },
        name_jp: "洗浄塔",
        name_vi: `Hệ tháp xử lý ${m.product_line} - Model ${m.model_code} (${m.flow_rate} m³/min, FRP)`,
        specs_text: `KT tham khảo: ${m.specs?.tower_dim || ""} · ${instNote}`,
        unit: "Set/Bộ",
        quantity: 1,
        cost_price: breakdown.tower.cost,
        base_price: breakdown.tower.base,
        adjustment: 1,
        unit_price: breakdown.tower.base,
        total_price: breakdown.tower.base,
        remark: "KYOWA VN",
        sub_lines: [],
      },
      {
        id: `${pfx}-fan`,
        stt: "2",
        item_type: "fan",
        included: !excludedComps.fan,
        merge_group: "",
        name_jp: "排気ファン",
        name_vi: `Quạt hút ${m.fan_model} (FRP)`,
        specs_text:
          m.specs?.fan_spec ||
          `${fmtVnd(m.flow_cmh)} CMH   ${m.fan_pressure_pa} Pa   ${m.motor_kw} Kw, 3phase ,380V,50Hz, 4P,IE3`,
        unit: "Set/Bộ",
        quantity: 1,
        cost_price: breakdown.fan.cost,
        base_price: breakdown.fan.base,
        adjustment: 1,
        unit_price: breakdown.fan.base,
        total_price: breakdown.fan.base,
        remark: "KYOWA",
        sub_lines: [],
      },
      {
        id: `${pfx}-pump`,
        stt: "3",
        item_type: "pump",
        included: !excludedComps.pump,
        merge_group: "",
        name_jp: "循環ポンプ",
        name_vi: `Bơm tuần hoàn ${m.pump_model}`,
        specs_text: m.specs?.pump_spec || m.pump_model,
        unit: "Set/Bộ",
        quantity: 1,
        cost_price: breakdown.pump.cost,
        base_price: breakdown.pump.base,
        adjustment: 1,
        unit_price: breakdown.pump.base,
        total_price: breakdown.pump.base,
        remark: "KYOWA JP",
        sub_lines: [],
      },
      {
        id: `${pfx}-panel`,
        stt: "4",
        item_type: "panel",
        included: !excludedComps.panel,
        merge_group: "",
        name_jp: "制御盤",
        name_vi: "Tủ điện điều khiển + Đấu dây",
        specs_text: "",
        unit: "Set/Bộ",
        quantity: 1,
        cost_price: breakdown.panel.cost,
        base_price: breakdown.panel.base,
        adjustment: 1,
        unit_price: breakdown.panel.base,
        total_price: breakdown.panel.base,
        remark: "KYOWA VN",
        sub_lines: [],
      },
      {
        id: `${pfx}-stage`,
        stt: "5",
        item_type: "stage",
        included: !excludedComps.stage,
        merge_group: "",
        name_jp: "架台・階段",
        name_vi: "Hệ sắt Stage, Ladder, sàn thao tác, ống khói",
        specs_text: `Ống khói: ${m.specs?.stack_dim || "φ 350 x 850 H"}`,
        unit: "Set/Bộ",
        quantity: 1,
        cost_price: breakdown.stage.cost,
        base_price: breakdown.stage.base,
        adjustment: 1,
        unit_price: breakdown.stage.base,
        total_price: breakdown.stage.base,
        remark: "KYOWA VN",
        sub_lines: [],
      },
    ];
  }

  function startDetailedFromF1(mode = "tower_bundle") {
    const m = getSelectedF1Model();
    if (!m) return;

    const today = new Date(Date.now() + 7 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const seq = String(state.quotations.length + 26).padStart(3, "0");
    const baseCode = `2601-${seq}`;
    const quoteNumber = `${baseCode}-01`;

    const excl = { ...(state.f1.excludedComponents || {}) };
    const exclInsts = { ...(state.f1.excludedDefaultInsts || {}) };
    const f1Calc = computeF1Totals(m);
    const isBasicQuote = mode === "basic_quote";
    const mgmtPct = f1Calc.mgmtPct;
    const vatPct = f1Calc.vatPct;

    let sections = [];
    if (isBasicQuote) {
      const coreItems = buildItemsForTowerModel(
        m,
        "itemized",
        excl,
        exclInsts,
        "item-a",
      );
      coreItems.push({
        id: "item-mgmt-basic",
        stt: String(coreItems.length + 1),
        item_type: "service_mgmt",
        included: true,
        merge_group: "",
        name_jp: "現場管理・設計・試運転費",
        name_vi: "Chi phí quản lý, thiết kế, vận hành",
        specs_text: "",
        unit: "Lot/Lần",
        quantity: 1,
        cost_price: f1Calc.mgmtCost,
        base_price: f1Calc.mgmtBase,
        adjustment: 1,
        unit_price: f1Calc.mgmtBase,
        total_price: f1Calc.mgmtBase,
        remark: "",
        sub_lines: [],
      });
      sections = [
        {
          id: "sec-a",
          code: "A./製造 Sản xuất",
          title: `A./製造 Sản xuất – ${m.product_line} Model ${m.model_code}`,
          showSubtotal: false,
          subtotalLabel: "TOTAL (A)",
          bundleMode: "single_total",
          model_ref: {
            product_line: m.product_line,
            model_code: String(m.model_code),
          },
          excluded_default_insts: exclInsts,
          items: coreItems,
        },
      ];
    } else if (mode === "tower_bundle") {
      sections = [
        {
          id: "sec-a",
          code: "A./製造 Sản xuất",
          title: "A./製造 Sản xuất",
          showSubtotal: true,
          subtotalLabel: "TOTAL (A)",
          bundleMode: "bundled_set",
          model_ref: {
            product_line: m.product_line,
            model_code: String(m.model_code),
          },
          excluded_default_insts: exclInsts,
          items: buildItemsForTowerModel(
            m,
            "tower_bundle",
            excl,
            exclInsts,
            "item-a",
          ),
        },
        {
          id: "sec-b",
          code: "B./他Khác",
          title: "B./他Khác",
          showSubtotal: true,
          subtotalLabel: "TOTAL (B)",
          bundleMode: "itemized",
          items: [
            {
              id: "item-b1",
              stt: "1",
              item_type: "service_mgmt",
              included: true,
              merge_group: "",
              name_jp: "現場管理・設計・試運転費",
              name_vi: "Thiết kế, quản lí, vận hành",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: f1Calc.mgmtCost,
              base_price: f1Calc.mgmtBase,
              adjustment: 1,
              unit_price: f1Calc.mgmtBase,
              total_price: f1Calc.mgmtBase,
              remark: "",
            },
            {
              id: "item-b2",
              stt: "2",
              item_type: "service",
              included: true,
              merge_group: "",
              name_jp: "運送費",
              name_vi: "Vận chuyển",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: 18000000,
              base_price: 26000000,
              adjustment: 1,
              unit_price: 26000000,
              total_price: 26000000,
              remark: "ko cẩu vào vị trí",
            },
            {
              id: "item-b3",
              stt: "3",
              item_type: "service",
              included: true,
              merge_group: "",
              name_jp: "現場設置",
              name_vi: "Lắp đặt tại công trình",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: 70000000,
              base_price: 104000000,
              adjustment: 1,
              unit_price: 104000000,
              total_price: 104000000,
              remark: "",
            },
          ],
        },
      ];
    } else {
      sections = [
        {
          id: "sec-a",
          code: "A./製造 Sản xuất",
          title: "A./製造 Sản xuất",
          showSubtotal: true,
          subtotalLabel: "TOTAL (A)",
          bundleMode: "itemized",
          model_ref: {
            product_line: m.product_line,
            model_code: String(m.model_code),
          },
          excluded_default_insts: exclInsts,
          items: buildItemsForTowerModel(
            m,
            "itemized",
            excl,
            exclInsts,
            "item-a",
          ),
        },
        {
          id: "sec-b",
          code: "B./他Khác",
          title: "B./他Khác",
          showSubtotal: true,
          subtotalLabel: "TOTAL (B)",
          bundleMode: "itemized",
          items: [
            {
              id: "item-b1",
              stt: "1",
              item_type: "service_mgmt",
              included: true,
              merge_group: "",
              name_jp: "現場管理・設計・試運転費",
              name_vi: "Thiết kế, quản lí, vận hành",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: f1Calc.mgmtCost,
              base_price: f1Calc.mgmtBase,
              adjustment: 1,
              unit_price: f1Calc.mgmtBase,
              total_price: f1Calc.mgmtBase,
              remark: "",
            },
            {
              id: "item-b2",
              stt: "2",
              item_type: "service",
              included: true,
              merge_group: "",
              name_jp: "運送費",
              name_vi: "Vận chuyển",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: 18000000,
              base_price: 26000000,
              adjustment: 1,
              unit_price: 26000000,
              total_price: 26000000,
              remark: "ko cẩu vào vị trí",
            },
            {
              id: "item-b3",
              stt: "3",
              item_type: "service",
              included: true,
              merge_group: "",
              name_jp: "現場設置",
              name_vi: "Lắp đặt tại công trình",
              specs_text: "",
              unit: "Lot/Lần",
              quantity: 1,
              cost_price: 70000000,
              base_price: 104000000,
              adjustment: 1,
              unit_price: 104000000,
              total_price: 104000000,
              remark: "",
            },
          ],
        },
      ];
    }

    const defaultNote5 = isBasicQuote
      ? state.f1.noteInstallTrans ||
        "Giá trên chưa bao gồm chi phí lắp đặt và vận chuyển."
      : "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ.\nBG trên chưa bao gồm phí nâng hạ tại công trình và cẩu đưa vào vị trí lắp đặt.";

    state.quickAddTargetSecIdx = 0;
    state.selectedGroupItemKeys = [];
    state.quickTowerProdLine = m.product_line;
    state.quickTowerModelCode = String(m.model_code);

    state.activeQuote = {
      id: null,
      quote_number: quoteNumber,
      base_code: baseCode,
      revision: 1,
      quote_date: today,
      doc_title: "御見積 BÁO GIÁ",
      flow_type: isBasicQuote ? "basic" : "detailed",
      layout_template: isBasicQuote
        ? "basic_single"
        : mode === "tower_bundle"
          ? "tower_bundle"
          : "itemized",
      mgmt_fee_mode: isBasicQuote ? "included_in_a" : "separate_to_b",
      mgmt_fee_percent: mgmtPct,
      status: "draft",
      customer_name: state.f1.customerName || "CÔNG TY KHÁCH HÀNG",
      customer_address: "",
      customer_phone: "",
      customer_contact: "Mr. / Mrs.",
      project_name:
        state.f1.projectName ||
        `Hệ thống xử lý khí ${m.product_line} - Model ${m.model_code}`,
      install_location: "",
      lead_time_days: 180,
      lead_time_note: "Ngày (kể từ ngày nhận cọc)",
      kkvn_address: "KCN Hòa Bình, Xã Thủ Thừa. Tỉnh Tây Ninh",
      stamp_type: "longan",
      approver_name: "Mr Bảo Trường",
      approver_phone: "0898-687-331",
      pic_username: state.currentUser?.username || "",
      pic_name: state.currentUser?.full_name || "Mr Bảo Trường",
      pic_phone: state.currentUser?.phone || "0898-687-331",
      signer_name: isBasicQuote
        ? state.currentUser?.full_name || "Nhân viên Kinh doanh"
        : "NGUYỄN BẢO TRƯỜNG",
      selected_product_line: m.product_line,
      selected_model_code: String(m.model_code),
      vat_percent: vatPct,
      sections,
      terms: {
        validity_days: 30,
        delivery_place_type: "",
        delivery_place_vi: "",
        delivery_place_jp: "",
        delivery_days: 180,
        delivery_note_vi: "Ngày (Tính từ khi nhận cọc)",
        delivery_note_jp: "日間 (頭金を受けてから)",
        warranty_months: 12,
        warranty_note_vi: "Tháng (Tính từ khi giao hàng)",
        warranty_note_jp: "か月（設置後から計算）",
        note_5_vi: defaultNote5,
        payment_mode: "installments_30_60_10",
        payment_lines: [
          "- Thanh toán lần 1 1回目 : Cọc 30% 契約時に30％前金",
          "- Thanh toán lần 2 2回目 : 60% sau khi giao hàng 納品後に60％",
          "- Thanh toán lần 3 3回目 : 10% sau khi lắp đặt 設置後に残り10％",
        ],
        bank_account_name_vi: "KYOWA KAKO VIETNAM CO.,LTD",
        bank_account_no: "3680022466",
        bank_name_vi: "BIDV Bank - Tan Binh Branch, HCMC",
        total_label_before_tax: isBasicQuote
          ? "TOTAL - Before TAX"
          : "Total (A) + (B) - Before TAX",
        mgmt_fee_percent: mgmtPct,
        auto_calc_mgmt: true,
        price_display_mode: isBasicQuote ? "single_total" : "itemized",
        spec_detail_level: isBasicQuote
          ? "basic"
          : state.f1.specDetailLevel || "detailed",
      },
      internal_notes: `Khởi tạo từ cấu hình cơ bản ${m.product_line} - Model ${m.model_code} (${f1Calc.selectedCount}/5 hạng mục, tổng cơ bản trước thuế: ${fmtVnd(f1Calc.subtotalBase)} VND).`,
    };

    recalcActiveQuoteTotals();
    markActiveQuoteClean();
    updateActiveQuoteBadge();
    showTab(isBasicQuote ? "print" : "flow2");
    toast(
      isBasicQuote
        ? `Đã tạo Báo giá cơ bản ${m.product_line} - Model ${m.model_code} (1 giá tổng, thông số gọn)!`
        : `Đã nạp cấu hình ${m.product_line} - Model ${m.model_code} sang Báo giá chi tiết!`,
    );
  }

  // ===========================================================================
  // TAB 2: FLOW 2 – LẬP & ĐIỀU CHỈNH BÁO GIÁ CHI TIẾT
  // ===========================================================================
  function isMgmtFeeItem(it) {
    if (!it) return false;
    if (it.item_type === "service_mgmt") return true;
    const vi = (it.name_vi || "").toLowerCase();
    const jp = (it.name_jp || "").trim();
    return (
      jp === "現場管理・設計・試運転費" ||
      vi.includes("thiết kế, quản l") ||
      vi.includes("chi phí quản lý, thiết kế")
    );
  }

  // Mã 28: Bỏ tỷ lệ % khỏi nội dung hiển thị dòng Phí quản lý, thiết kế, vận hành (tỷ lệ vẫn dùng để tính)
  function sanitizeMgmtFeeText(it) {
    if (!it || !isMgmtFeeItem(it)) {
      return { name_vi: it?.name_vi || "", specs_text: it?.specs_text || "" };
    }
    const rawVi = String(it.name_vi || "");
    const cleanVi =
      rawVi
        .replace(/\s*[\(\[（]\s*\d+(?:[.,]\d+)?\s*%\s*[\)\]）]/g, "")
        .replace(/\s+\d+(?:[.,]\d+)?\s*%(?=\s|$)/g, "")
        .replace(/\s{2,}/g, " ")
        .trim() || "Chi phí quản lý, thiết kế, vận hành";
    const rawSpecs = String(it.specs_text || "").trim();
    const cleanSpecs = /^khoản\s+\d+(?:[.,]\d+)?\s*%\s+chi phí quản lý/i.test(
      rawSpecs,
    )
      ? ""
      : rawSpecs
          .replace(/\s*[\(\[（]?\s*\d+(?:[.,]\d+)?\s*%\s*[\)\]）]?/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();
    return { name_vi: cleanVi, specs_text: cleanSpecs };
  }

  // Mã 26: Chuẩn hóa Địa điểm giao hàng (3 lựa chọn cố định + Khác bắt buộc nhập tay)
  const DELIVERY_PLACE_PRESETS = {
    kyowa_factory: {
      vi: "Nhà máy Kyowa",
      jp: "協和化工ベトナム工場渡し",
    },
    construction_site: {
      vi: "Tại chân công trình",
      jp: "工事現場で引き渡し",
    },
  };

  function resolveDeliveryPlace(termsObj) {
    const t = termsObj && typeof termsObj === "object" ? termsObj : {};
    const hasExplicit = Object.prototype.hasOwnProperty.call(
      t,
      "delivery_place_type",
    );
    let type = String(t.delivery_place_type || "").trim();
    let vi = String(t.delivery_place_vi || "").trim();
    let jp = String(t.delivery_place_jp || "").trim();

    if (!hasExplicit) {
      const low = vi.toLowerCase();
      if (!vi) type = "";
      else if (low === "nhà máy kyowa" || low.includes("nhà máy kyowa"))
        type = "kyowa_factory";
      else if (low === "tại chân công trình" || low === "tại công trình")
        type = "construction_site";
      else type = "other";
    }

    if (type === "kyowa_factory") {
      vi = DELIVERY_PLACE_PRESETS.kyowa_factory.vi;
      jp = DELIVERY_PLACE_PRESETS.kyowa_factory.jp;
    } else if (type === "construction_site") {
      vi = DELIVERY_PLACE_PRESETS.construction_site.vi;
      jp = DELIVERY_PLACE_PRESETS.construction_site.jp;
    } else if (type === "other") {
      if (
        !jp ||
        jp === DELIVERY_PLACE_PRESETS.construction_site.jp ||
        jp === DELIVERY_PLACE_PRESETS.kyowa_factory.jp
      ) {
        jp = vi;
      }
    } else {
      type = "";
      vi = "";
      jp = "";
    }

    const validForSave = Boolean(type && vi);
    const saveError = !validForSave
      ? type === "other"
        ? 'Bạn đã chọn Địa điểm giao hàng "Khác", bắt buộc nhập nội dung địa điểm giao hàng trước khi lưu.'
        : "Vui lòng chọn Địa điểm giao hàng (Nhà máy Kyowa / Tại chân công trình / Khác) trước khi lưu hoặc gửi duyệt."
      : "";
    const validForExport = Boolean(type && vi);
    const exportError = validForExport
      ? ""
      : "Vui lòng chọn Địa điểm giao hàng (Nhà máy Kyowa / Tại chân công trình / Khác) trước khi xuất PDF hoặc Excel.";

    return {
      type,
      vi,
      jp,
      validForSave,
      saveError,
      validForExport,
      exportError,
    };
  }

  // Mã 27: Nhận diện nhóm "Khác" (chi phí chung) & sắp xếp luôn đứng sau cùng (sau tất cả các hệ tháp)
  function isOtherGeneralSection(sec) {
    if (!sec) return false;
    if (sec.is_other_section === true) return true;
    const raw = `${sec.code || ""} ${sec.title || ""}`.trim().toLowerCase();
    if (!raw) return false;
    const looksLikeOther =
      raw.includes("他") ||
      /(^|[\s.\/\-–])khác($|[\s.\/\-–(])/.test(raw) ||
      raw.includes("chi phí chung");
    if (!looksLikeOther) return false;
    return !sectionHasTower(sec);
  }

  function relabelSectionLetter(sec, newLetter) {
    if (!sec || !newLetter) return;
    const oldLetter = extractExplicitSectionLetter(sec);
    if (!oldLetter || oldLetter === newLetter) return;

    const leadRe = new RegExp(`^${oldLetter}(\\s*[\\.\\/])`, "i");
    if (sec.code && leadRe.test(String(sec.code).trim())) {
      sec.code = String(sec.code).trim().replace(leadRe, `${newLetter}$1`);
    } else if (
      sec.code &&
      new RegExp(`^${oldLetter}$`, "i").test(String(sec.code).trim())
    ) {
      sec.code = `${newLetter}.`;
    }
    if (sec.title && leadRe.test(String(sec.title).trim())) {
      sec.title = String(sec.title).trim().replace(leadRe, `${newLetter}$1`);
    }
    // Cập nhật "Khu vực C" -> "Khu vực B" nếu là tiêu đề sinh tự động
    if (sec.title) {
      const areaRe = new RegExp(`(Khu vực\\s+)${oldLetter}(?=\\s|$|[-–])`, "i");
      if (areaRe.test(sec.title)) {
        sec.title = sec.title.replace(areaRe, `$1${newLetter}`);
      }
    }
    if (
      sec.subtotalLabel &&
      /^TOTAL\s*\(\s*[A-Za-z]+\s*\)$/i.test(String(sec.subtotalLabel).trim())
    ) {
      sec.subtotalLabel = `TOTAL (${newLetter})`;
    }
    // Đồng bộ ký hiệu phân hệ con bên trong nếu dùng tiền tố chữ cái cũ (VD: C1 -> B1)
    const sysPrefixRe = new RegExp(`^${oldLetter}(\\.?\\d+\\.?)$`, "i");
    (sec.items || []).forEach((it) => {
      if (
        isAnySystemHeader(it) &&
        it.stt &&
        sysPrefixRe.test(String(it.stt).trim())
      ) {
        it.stt = String(it.stt).trim().replace(sysPrefixRe, `${newLetter}$1`);
      }
    });
  }

  function getOrderedSectionsCopy(sections = []) {
    const list = Array.isArray(sections) ? sections : [];
    const mainSecs = [];
    const otherSecs = [];
    list.forEach((s) => {
      if (isOtherGeneralSection(s)) otherSecs.push(s);
      else mainSecs.push(s);
    });
    const reordered = [...mainSecs, ...otherSecs];
    const orderChanged = reordered.some((s, i) => s !== list[i]);
    const lettersOutOfOrder =
      reordered.length > 1 &&
      otherSecs.length > 0 &&
      reordered.some((s, i) => {
        const l = extractExplicitSectionLetter(s);
        return l && l !== indexToAlpha(i);
      });
    if (!orderChanged && !lettersOutOfOrder) {
      return list;
    }
    return reordered.map((sec, idx) => {
      const copy = {
        ...sec,
        items: (sec.items || []).map((it) => ({ ...it })),
      };
      relabelSectionLetter(copy, indexToAlpha(idx));
      return copy;
    });
  }

  function normalizeSectionsOrder(q) {
    if (!q || !Array.isArray(q.sections) || q.sections.length === 0)
      return false;
    const orig = q.sections;
    const mainSecs = [];
    const otherSecs = [];
    orig.forEach((s) => {
      if (isOtherGeneralSection(s)) otherSecs.push(s);
      else mainSecs.push(s);
    });
    if (otherSecs.length === 0) return false;

    const reordered = [...mainSecs, ...otherSecs];
    const orderChanged = reordered.some((s, i) => s !== orig[i]);
    const lettersOutOfOrder = reordered.some((s, i) => {
      const l = extractExplicitSectionLetter(s);
      return l && l !== indexToAlpha(i);
    });

    if (orderChanged || lettersOutOfOrder) {
      const prevTargetSec = orig[state.quickAddTargetSecIdx];
      q.sections = reordered;
      q.sections.forEach((sec, idx) => {
        relabelSectionLetter(sec, indexToAlpha(idx));
      });
      if (prevTargetSec) {
        const newIdx = q.sections.indexOf(prevTargetSec);
        if (newIdx >= 0) state.quickAddTargetSecIdx = newIdx;
      }
      // Đồng bộ nhãn tổng trước thuế dạng công thức tự động Total (A) + (B) + ... - Before TAX
      if (q.terms && typeof q.terms.total_label_before_tax === "string") {
        if (
          /^Total\s*\([A-Z]\)(?:\s*\+\s*\([A-Z]\))*\s*-\s*Before TAX$/i.test(
            q.terms.total_label_before_tax.trim(),
          )
        ) {
          const activeLetters = q.sections
            .filter((s) =>
              (s.items || []).some(
                (it) => it.included !== false && !isSystemHeaderItem(it),
              ),
            )
            .map((s, idx) => getSectionLetterPrefix(s, idx));
          if (activeLetters.length >= 2) {
            q.terms.total_label_before_tax = `Total ${activeLetters.map((l) => `(${l})`).join(" + ")} - Before TAX`;
          }
        }
      }
      return true;
    }
    return false;
  }

  function isSystemHeaderItem(it) {
    return Boolean(it && it.item_type === "system_header");
  }

  function isPricedSystemHeader(it) {
    return Boolean(
      it && !isSystemHeaderItem(it) && isSystemHeaderSttPattern(it.stt),
    );
  }

  function isAnySystemHeader(it) {
    return isSystemHeaderItem(it) || isPricedSystemHeader(it);
  }

  function hasItemPricing(it) {
    if (!it) return false;
    return (
      Number(it.total_price || 0) > 0 ||
      Number(it.unit_price || 0) > 0 ||
      Number(it.base_price || 0) > 0
    );
  }

  function indexToAlpha(idx) {
    let n = Math.max(0, Math.floor(Number(idx) || 0));
    let res = "";
    while (true) {
      res = String.fromCharCode(65 + (n % 26)) + res;
      n = Math.floor(n / 26) - 1;
      if (n < 0) break;
    }
    return res;
  }

  function alphaToIndex(str) {
    const s = String(str || "")
      .trim()
      .toUpperCase();
    if (!/^[A-Z]+$/.test(s)) return -1;
    let res = 0;
    for (let i = 0; i < s.length; i++) {
      res = res * 26 + (s.charCodeAt(i) - 64);
    }
    return res - 1;
  }

  function extractExplicitSectionLetter(sec) {
    if (!sec) return "";
    const candidates = [sec.title, sec.code];
    for (const raw of candidates) {
      const s = String(raw || "").trim();
      if (!s) continue;
      // Ưu tiên dạng "A.", "A./", "B.", "C./", "D. ..."
      const m1 = s.match(/^([A-Za-z])\s*[\.\/]/);
      if (m1) return m1[1].toUpperCase();
      // Dạng "C - Khu vực C", "D: ..."
      const m2 = s.match(/^([A-Za-z])\s+[-–:]/);
      if (m2) return m2[1].toUpperCase();
      // Dạng cũ "A1./ Khu vực 1" -> lấy chữ cái gốc A
      const m3 = s.match(/^([A-Za-z])\d+\s*[\.\/]/);
      if (m3) return m3[1].toUpperCase();
      // Chỉ có đúng 1 chữ cái "A", "B", "C"
      if (/^[A-Za-z]$/.test(s)) return s.toUpperCase();
    }
    const subLbl = String(sec.subtotalLabel || "").trim();
    const mSub = subLbl.match(/TOTAL\s*\(\s*([A-Za-z])\s*\)/i);
    if (mSub) return mSub[1].toUpperCase();
    return "";
  }

  function getSectionLetterPrefix(sec, fallbackIdx = 0) {
    const explicit = extractExplicitSectionLetter(sec);
    if (explicit) return explicit;
    return indexToAlpha(Math.max(0, Number(fallbackIdx || 0)));
  }

  function getNextSectionLetter(sections = []) {
    const list = Array.isArray(sections) ? sections : [];
    if (list.length === 0) return "A";
    let maxIdx = -1;
    list.forEach((sec, idx) => {
      const explicit = extractExplicitSectionLetter(sec);
      const letterIdx = explicit ? alphaToIndex(explicit) : idx;
      if (letterIdx > maxIdx) maxIdx = letterIdx;
      if (idx > maxIdx) maxIdx = idx;
    });
    return indexToAlpha(maxIdx + 1);
  }

  function isSystemHeaderSttPattern(val) {
    const s = String(val ?? "").trim();
    return /^[A-Za-z]\.?\d+\.?$/.test(s);
  }

  function normalizeSystemHeaderStt(val) {
    const s = String(val ?? "").trim();
    if (!s) return "";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function getNextSystemHeaderCode(sec, secIdx = 0) {
    const prefix = getSectionLetterPrefix(sec, secIdx);
    const headers = (sec?.items || []).filter((x) => isAnySystemHeader(x));
    let maxNum = 0;
    let prefersDot = false;
    const prefixRe = new RegExp(`^${prefix}(\\.?)(\\d+)\\.?$`, "i");
    headers.forEach((h) => {
      const sttStr = String(h.stt || "").trim();
      const m = sttStr.match(prefixRe);
      if (m) {
        if (m[1] === ".") prefersDot = true;
        const n = parseInt(m[2], 10);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    });
    const nextNum = Math.max(headers.length, maxNum) + 1;
    return prefersDot ? `${prefix}.${nextNum}` : `${prefix}${nextNum}`;
  }

  function computeMgmtFeeAmounts(q, customPct) {
    if (!q)
      return {
        pct: 5,
        prodCostSum: 0,
        prodBaseSum: 0,
        cost: 0,
        base: 0,
        areaCount: 0,
      };
    const rawPct =
      customPct !== undefined
        ? customPct
        : (q.mgmt_fee_percent ?? q.terms?.mgmt_fee_percent ?? 5);
    const pct = Math.min(100, Math.max(0, Number(rawPct ?? 5)));

    let prodCostSum = 0;
    let prodBaseSum = 0;
    let hasAnyProdItems = false;
    let areaCount = 0;

    // Mã 09: Tổng hợp thiết bị sản xuất trên TẤT CẢ các khu vực / hệ (A1, A2, ...), bỏ qua mục không báo giá & tiêu đề hệ
    (q.sections || []).forEach((sec) => {
      let secHasIncludedProd = false;
      (sec.items || []).forEach((it) => {
        if (isSystemHeaderItem(it)) return;
        if (!isMgmtFeeItem(it) && it.item_type !== "service") {
          hasAnyProdItems = true;
          if (it.included === false) return;
          secHasIncludedProd = true;
          const qty = Math.max(1, Number(it.quantity || 1));
          prodBaseSum += Math.round(Number(it.base_price || 0) * qty);
          if (it.cost_price !== null && it.cost_price !== undefined) {
            prodCostSum += Math.round(Number(it.cost_price || 0) * qty);
          }
        }
      });
      if (secHasIncludedProd) areaCount++;
    });

    if (
      !hasAnyProdItems &&
      prodBaseSum <= 0 &&
      q.selected_product_line &&
      q.selected_model_code
    ) {
      const refModel = state.models.find(
        (m) =>
          m.product_line === q.selected_product_line &&
          String(m.model_code) === String(q.selected_model_code),
      );
      if (refModel) {
        prodCostSum =
          (refModel.tower_cost || 0) +
          (refModel.fan_cost || 0) +
          (refModel.pump_cost || 0) +
          (refModel.panel_cost || 0) +
          (refModel.stage_cost || 0);
        prodBaseSum =
          (refModel.tower_base || 0) +
          (refModel.fan_base || 0) +
          (refModel.pump_base || 0) +
          (refModel.panel_base || 0) +
          (refModel.stage_base || 0);
      }
    }

    const base = Math.round(prodBaseSum * (pct / 100));
    const cost =
      prodCostSum > 0
        ? Math.round(prodCostSum * (pct / 100))
        : Math.round(base / 2);
    return { pct, prodCostSum, prodBaseSum, cost, base, areaCount };
  }

  function syncAutoMgmtFee(q) {
    if (!q) return;
    const autoCalc = q.terms?.auto_calc_mgmt !== false;
    if (!autoCalc) return;
    const mgmtInfo = computeMgmtFeeAmounts(q);
    (q.sections || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (isSystemHeaderItem(it)) return;
        if (isMgmtFeeItem(it)) {
          it.item_type = "service_mgmt";
          // Mã 28: Luôn loại bỏ tỷ lệ % khỏi tên & mô tả hiển thị (vẫn dùng tỷ lệ % để tính giá)
          const cleanMgmt = sanitizeMgmtFeeText(it);
          it.name_vi = cleanMgmt.name_vi;
          it.specs_text = cleanMgmt.specs_text;
          if (it.included === false || it._manualMgmtPrice) return;
          it.cost_price = mgmtInfo.cost;
          it.base_price = mgmtInfo.base;
          if (!it._keepExactUnitPrice) {
            it.unit_price = Math.max(
              0,
              Math.round(mgmtInfo.base * Number(it.adjustment ?? 1)),
            );
          }
        }
      });
    });
  }

  function splitSectionIntoSubBlocks(items = []) {
    const blocks = [];
    let current = { header: null, items: [], headerIsPriced: false };
    (items || []).forEach((it) => {
      if (isAnySystemHeader(it)) {
        if (current.header || current.items.length > 0) {
          blocks.push(current);
        }
        current = {
          header: it,
          items: [],
          headerIsPriced: isPricedSystemHeader(it),
        };
      } else {
        current.items.push(it);
      }
    });
    if (current.header || current.items.length > 0) {
      blocks.push(current);
    }
    return blocks;
  }

  function getBlockPricedItems(blk) {
    if (!blk) return [];
    const out = [];
    if (
      blk.header &&
      blk.headerIsPriced &&
      blk.header.included !== false &&
      hasItemPricing(blk.header)
    ) {
      out.push(blk.header);
    }
    (blk.items || []).forEach((x) => {
      if (x.included !== false) out.push(x);
    });
    return out;
  }

  function renumberSectionItems(sec, forceResetCustom = false, secIdx = null) {
    if (!sec || !Array.isArray(sec.items)) return;
    let resolvedIdx = secIdx;
    if (resolvedIdx === null || resolvedIdx === undefined) {
      const idxInActive = (state.activeQuote?.sections || []).indexOf(sec);
      resolvedIdx = idxInActive >= 0 ? idxInActive : 0;
    }
    const secLetter = getSectionLetterPrefix(sec, resolvedIdx);
    const blocks = splitSectionIntoSubBlocks(sec.items);
    let headerIdx = 0;

    blocks.forEach((blk) => {
      if (blk.header) {
        headerIdx++;
        if (blk.header.included === false) {
          // giữ nguyên ký hiệu hệ để khi bật lại không mất
        } else if (!String(blk.header.stt || "").trim()) {
          blk.header.stt = `${secLetter}${headerIdx}`;
        }
      }

      // Thu thập các STT tùy chỉnh hợp lệ trong cụm con này để không bao giờ đánh số tự động trùng với STT người dùng tự đặt
      const takenCustomStts = new Set();
      if (!forceResetCustom) {
        blk.items.forEach((it) => {
          if (
            it.included !== false &&
            it.stt_custom &&
            String(it.stt || "").trim() !== ""
          ) {
            takenCustomStts.add(String(it.stt).trim());
          }
        });
      }

      let seq = 1;
      blk.items.forEach((it) => {
        if (it.included === false) {
          it.stt = "—";
          return;
        }
        if (
          !forceResetCustom &&
          it.stt_custom &&
          String(it.stt || "").trim() !== ""
        ) {
          return;
        }
        while (takenCustomStts.has(String(seq))) seq++;
        it.stt = String(seq++);
        it.stt_custom = false;
      });
    });
  }

  function renumberAllSections(q, forceResetCustom = false) {
    if (!q || !Array.isArray(q.sections)) return;
    q.sections.forEach((sec, sIdx) =>
      renumberSectionItems(sec, forceResetCustom, sIdx),
    );
  }

  function healDuplicateOrBrokenSectionStts(q) {
    if (!q || !Array.isArray(q.sections)) return;
    q.sections.forEach((sec, sIdx) => {
      const blocks = splitSectionIntoSubBlocks(sec.items || []);
      let needsRenumber = false;
      blocks.forEach((blk) => {
        const active = blk.items.filter((it) => it.included !== false);
        const stts = active.map((it) => String(it.stt ?? "").trim());
        const hasEmptyOrDash = stts.some((s) => !s || s === "—");
        // Chỉ tự sửa trùng cho các mục không có cờ tùy chỉnh (tránh xóa mất STT tùy chỉnh người dùng vừa nhập như A1.)
        const hasDuplicate = new Set(stts).size !== stts.length;
        if (hasEmptyOrDash || hasDuplicate) {
          needsRenumber = true;
        }
      });

      if (needsRenumber) {
        renumberSectionItems(sec, false, sIdx);
      } else {
        (sec.items || []).forEach((it) => {
          if (!isAnySystemHeader(it) && it.included === false) it.stt = "—";
        });
      }
    });
  }

  function normalizeItemPricing(it) {
    if (!it) return;
    if (it.included === undefined) it.included = true;
    it.quantity = Math.max(1, Number(it.quantity || 1));
    if (it.cost_price !== null && it.cost_price !== undefined) {
      it.cost_price = Math.max(0, Number(it.cost_price || 0));
    }
    it.base_price = Math.max(0, Number(it.base_price || 0));

    let adj = it.adjustment;
    if (
      adj === null ||
      adj === undefined ||
      adj === "" ||
      Number.isNaN(Number(adj))
    ) {
      adj = 1;
    } else {
      adj = Number(adj);
    }

    // Tương thích dữ liệu cũ (chênh lệch cộng/trừ VND chuyển sang hệ số nhân)
    if (adj < 0) {
      adj =
        it.base_price > 0 && Number(it.unit_price) >= 0
          ? Number(
              (Math.max(0, Number(it.unit_price)) / it.base_price).toFixed(4),
            )
          : 1;
    } else if (
      adj === 0 &&
      it.base_price > 0 &&
      Number(it.unit_price) === it.base_price
    ) {
      adj = 1;
    } else if (adj > 100 && it.base_price > 0) {
      const legacyUnit =
        Number(it.unit_price) > 0 ? Number(it.unit_price) : it.base_price + adj;
      adj = Number((legacyUnit / it.base_price).toFixed(4));
    }

    it.adjustment = Math.max(0, adj);
    if (
      it.unit_price === undefined ||
      it.unit_price === null ||
      Number.isNaN(Number(it.unit_price))
    ) {
      it.unit_price = Math.max(0, Math.round(it.base_price * it.adjustment));
    } else if (!it._keepExactUnitPrice && it.base_price > 0) {
      const expectedUnit = Math.max(
        0,
        Math.round(it.base_price * it.adjustment),
      );
      if (
        Math.abs(Number(it.unit_price) - expectedUnit) >
        Math.max(1000, it.base_price * 0.0002)
      ) {
        it.unit_price = expectedUnit;
      } else {
        it.unit_price = Math.max(0, Math.round(Number(it.unit_price)));
      }
    } else {
      it.unit_price = Math.max(0, Math.round(Number(it.unit_price || 0)));
    }
  }

  function recalcActiveQuoteTotals() {
    const q = state.activeQuote;
    if (!q) return;

    // Mã 27: Đảm bảo tất cả các hệ tháp liệt kê liền nhau, nhóm "Khác" (chi phí chung) luôn nằm cuối cùng
    normalizeSectionsOrder(q);

    // Đảm bảo dữ liệu breakdown cho các gói tháp cũ & tự động đồng bộ Phí QL/TK (Mã 04, 09, 10)
    (q.sections || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (it.item_type === "tower_bundle") {
          hydrateTowerBundleBreakdown(it, q, sec);
        }
        if (isMgmtFeeItem(it)) {
          const cleanMgmt = sanitizeMgmtFeeText(it);
          it.name_vi = cleanMgmt.name_vi;
          it.specs_text = cleanMgmt.specs_text;
        }
        normalizeItemPricing(it);
      });
    });

    syncAutoMgmtFee(q);
    healDuplicateOrBrokenSectionStts(q);

    let subCost = 0;
    let subBase = 0;
    let subBeforeTax = 0;

    (q.sections || []).forEach((sec) => {
      let secTotal = 0;
      (sec.items || []).forEach((it) => {
        if (isSystemHeaderItem(it)) {
          it.quantity = 0;
          it.cost_price = 0;
          it.base_price = 0;
          it.unit_price = 0;
          it.total_price = 0;
          return;
        }
        normalizeItemPricing(it);
        if (it.included === false) {
          it.total_price = 0;
          return;
        }
        const qty = it.quantity;
        const base = it.base_price;
        const unitP = it.unit_price;
        it.total_price = Math.round(unitP * qty);
        secTotal += it.total_price;
        subBeforeTax += it.total_price;
        subBase += Math.round(base * qty);
        if (it.cost_price !== null && it.cost_price !== undefined) {
          subCost += Math.round(Number(it.cost_price) * qty);
        }
      });
      sec.subtotal = secTotal;
    });

    q.subtotal_cost = subCost;
    q.subtotal_base = subBase;
    q.subtotal_before_tax = subBeforeTax;
    q.vat_amount = Math.round(
      subBeforeTax * (Math.max(0, Number(q.vat_percent || 0)) / 100),
    );
    q.total_after_tax = subBeforeTax + q.vat_amount;
  }

  function detectServiceCoverage(q) {
    let hasShip = false;
    let hasInstall = false;
    (q?.sections || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (it.included === false) return;
        const txt = `${it.name_vi || ""} ${it.name_jp || ""}`.toLowerCase();
        if (txt.includes("vận chuyển") || txt.includes("運送費"))
          hasShip = true;
        if (txt.includes("lắp đặt") || txt.includes("現場設置"))
          hasInstall = true;
      });
    });
    return { hasShip, hasInstall };
  }

  function resolveQuotePeople(q) {
    if (!q) {
      return {
        creatorUsername: "",
        creatorName: "—",
        creatorHandle: "",
        picName: "—",
        picPhone: "",
        approverName: "—",
        approverPhone: "",
        approvedBy: "",
        approvedAt: "",
        isDiffActualApprover: false,
      };
    }
    const rawCreatorUser = String(
      q.created_by || (!q.id ? state.currentUser?.username || "" : ""),
    ).trim();
    const matchedCreator = rawCreatorUser
      ? (state.users || []).find(
          (u) =>
            String(u.username || "").toLowerCase() ===
            rawCreatorUser.toLowerCase(),
        )
      : null;
    const creatorName =
      String(
        q.created_by_name ||
          matchedCreator?.full_name ||
          (rawCreatorUser ? `@${rawCreatorUser}` : "—"),
      ).trim() || "—";
    const creatorHandle = rawCreatorUser ? `@${rawCreatorUser}` : "";

    const picUsername = resolveQuotePicUsername(q);
    const matchedPicUser = picUsername
      ? (state.users || []).find(
          (u) =>
            String(u.username || "").toLowerCase() ===
            picUsername.toLowerCase(),
        )
      : null;
    const picName =
      String(q.pic_name || matchedPicUser?.full_name || "").trim() ||
      (picUsername ? `@${picUsername}` : "—");
    const picHandle = picUsername ? `@${picUsername}` : "";
    const picPhone = String(q.pic_phone || matchedPicUser?.phone || "").trim();

    const approverName = String(q.approver_name || "").trim() || "—";
    const approverPhone = String(q.approver_phone || "").trim();
    const approvedBy = String(q.approved_by || "").trim();
    const approvedAt = String(q.approved_at || "").trim();
    const isDiffActualApprover = Boolean(
      approvedBy &&
      approverName !== "—" &&
      approvedBy.toLowerCase() !== approverName.toLowerCase(),
    );

    return {
      creatorUsername: rawCreatorUser,
      creatorName,
      creatorHandle,
      picUsername,
      picHandle,
      picName,
      picPhone,
      approverName,
      approverPhone,
      approvedBy,
      approvedAt,
      isDiffActualApprover,
    };
  }

  function renderFlow2() {
    const container = document.getElementById("view-flow2");
    if (!container) return;
    if (!state.activeQuote) {
      container.innerHTML = `<div class="card"><p>Chưa có báo giá nào đang mở. Vui lòng chọn từ Luồng 1 hoặc Danh sách báo giá.</p></div>`;
      return;
    }

    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    q.terms = q.terms || {};
    const showCost = state.permissions.canViewCost;
    const canApprove = state.permissions.canApproveQuote;
    const canEdit = canUserEditQuote(q);

    const statusLabels = QUOTE_STATUS_LABELS;
    const isBasic = isBasicQuote(q);
    const isDeleted = Number(q.is_deleted || 0) === 1;
    const isCancelled = q.status === "cancelled";
    const isSuperseded = q.status === "superseded";
    const isPendingApproval = q.status === "pending_approval";
    const isCurrentPic = isCurrentUserQuotePic(q);
    const canTransferPic = canUserTransferPic(q);
    const canWithdraw = canUserWithdrawQuote(q);
    const canSendBasic = canUserSendBasicQuote(q);
    const canMarkSentOfficial = canUserMarkSent(q);
    const canCancel = canUserCancelQuote(q);
    const expState = getQuoteExportState(q);

    const instrumentsAndOptions = state.equipment.filter(
      (e) => e.category === "instrument" || e.category === "option",
    );
    const standaloneFansPumps = state.equipment.filter(
      (e) => e.category === "fan" || e.category === "pump",
    );
    const serviceCatalog = state.equipment.filter(
      (e) => e.category === "service",
    );

    const secList = q.sections || [];
    if (state.quickAddTargetSecIdx >= secList.length) {
      state.quickAddTargetSecIdx = Math.max(0, secList.length - 1);
    }
    const targetSecIdx = Math.max(0, Number(state.quickAddTargetSecIdx || 0));
    const targetSecLetter = getSectionLetterPrefix(
      secList[targetSecIdx],
      targetSecIdx,
    );

    const productLines = [...new Set(state.models.map((m) => m.product_line))];
    if (
      !productLines.includes(state.quickTowerProdLine) &&
      productLines.length > 0
    ) {
      state.quickTowerProdLine = productLines[0];
    }
    const quickTowerModels = state.models.filter(
      (m) => m.product_line === state.quickTowerProdLine,
    );
    if (
      quickTowerModels.length > 0 &&
      !quickTowerModels.some(
        (m) => String(m.model_code) === String(state.quickTowerModelCode),
      )
    ) {
      state.quickTowerModelCode = String(quickTowerModels[0].model_code);
    }

    const priceDisplayMode = q.terms.price_display_mode || "itemized";
    const specDetailLevel = q.terms.spec_detail_level || "detailed";
    const autoCalcMgmt = q.terms.auto_calc_mgmt !== false;
    const svcCov = detectServiceCoverage(q);
    const existingGroupNames = [
      ...new Set(
        secList.flatMap((s) =>
          (s.items || [])
            .map((it) => String(it.merge_group || "").trim())
            .filter(Boolean),
        ),
      ),
    ];

    const isDirectorEmerg = isDirectorEmergencyEdit(q);
    const canDirTakeover = canDirectorTakeoverRejected(q);
    const showDirectorEditedTag = hasDirectorEditedBadge(q);
    const dpState = resolveDeliveryPlace(q.terms);
    const pplTop = resolveQuotePeople(q);

    container.innerHTML = `
      <div id="remoteUpdateBannerHost"></div>
      ${
        canDirTakeover || isDirectorEmerg
          ? `
        <div class="director-emergency-banner">
          <div style="flex:1 1 380px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <strong style="color:#4338ca;font-size:13.5px;">${iconSvg("edit")} Chế Độ Giám Đốc Xử Lý Gấp (Báo Giá Cần Chỉnh Sửa)</strong>
              <span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span>
            </div>
            <div style="font-size:12.5px;color:#312e81;line-height:1.5;">
              ${
                canDirTakeover
                  ? `Người tạo: <strong>${esc(pplTop.creatorName)}</strong> (${esc(pplTop.creatorHandle || "—")}) · PIC hiện tại: <strong>${esc(pplTop.picName)}</strong>${pplTop.picHandle ? ` (${esc(pplTop.picHandle)})` : ""}`
                  : `Bạn đang giữ quyền <strong>PIC</strong> xử lý gấp báo giá này (Người tạo: <strong>${esc(pplTop.creatorName)}</strong>${pplTop.creatorHandle ? ` ${esc(pplTop.creatorHandle)}` : ""} — đã tự động khóa sửa/gửi duyệt).`
              }
            </div>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            ${
              canDirTakeover
                ? `
              <button type="button" class="btn btn-sm btn-primary" style="background:#4f46e5;border-color:#4338ca;" onclick="App.startDirectorTakeoverEdit()"
                      title="Chuyển người phụ trách (PIC) sang bạn, gắn nhãn Giám đốc chỉnh sửa và duyệt, tự động khóa thao tác của Sales cũ và gửi thông báo ngay">
                ${iconSvg("edit")} Sửa (Chuyển PIC sang tôi)
              </button>
              <button type="button" class="btn btn-sm btn-navy" onclick="App.openTransferPicModal(${q.id})"
                      title="Chuyển quyền phụ trách (PIC) sang Sales khác (Sales mới được sửa và gửi duyệt bình thường, Sales cũ bị khóa)">
                ⇄ Chuyển PIC
              </button>
            `
                : `
              <span style="font-size:12px;font-weight:700;color:#4338ca;background:#eef2ff;border:1px solid #c7d2fe;padding:4px 9px;border-radius:6px;">
                ✓ Đang là PIC xử lý gấp
              </span>
              ${
                canTransferPic
                  ? `
                <button type="button" class="btn btn-sm btn-navy" onclick="App.openTransferPicModal(${q.id})"
                        title="Bàn giao lại quyền phụ trách (PIC) sang Sales khác (ghi rõ người chuyển, người nhận và thời điểm)">
                  ⇄ Chuyển PIC
                </button>
              `
                  : ""
              }
            `
            }
          </div>
        </div>
      `
          : ""
      }
      ${
        !canEdit && !canDirTakeover
          ? `
        <div class="alert-box ${isDeleted || isCancelled ? "alert-danger" : "alert-warn"}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="flex:1 1 360px;">
            ${
              isDeleted
                ? `
              <strong>Báo giá đã bị xóa mềm:</strong> Hồ sơ <strong>${esc(q.quote_number)}</strong> đã bị xóa bởi <strong>${esc(q.deleted_by_name || q.deleted_by || "Quản trị viên")}</strong>${q.deleted_at ? ` lúc <strong>${esc(formatDateTimeVN(q.deleted_at))}</strong>` : ""}. Mọi thao tác chỉnh sửa, lưu, gửi duyệt và In/PDF đều đã bị chặn.
            `
                : isCancelled
                  ? `
              <strong>Báo giá đã bị hủy hiệu lực:</strong> Hồ sơ <strong>${esc(q.quote_number)}</strong> đã bị hủy bởi <strong>${esc(q.cancelled_by_name || q.cancelled_by || "Quản trị viên")}</strong>${q.cancelled_at ? ` lúc <strong>${esc(formatDateTimeVN(q.cancelled_at))}</strong>` : ""}${q.cancelled_reason ? ` — Lý do: <strong>${esc(q.cancelled_reason)}</strong>` : ""}. Mọi thao tác chỉnh sửa và In/PDF đều bị chặn.
            `
                  : isSuperseded
                    ? `
              <strong>Báo giá Đã thay thế (Chỉ đọc):</strong> Hồ sơ <strong>${esc(q.quote_number)}</strong> đã được thay thế bởi phiên bản mới hơn (Rev mới) nên ở chế độ chỉ đọc.
            `
                    : isPendingApproval
                      ? `
              <strong>Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn</strong>
              <div style="font-size:12.5px;margin-top:3px;color:#78350f;">Mọi thao tác thêm, sửa, xóa hạng mục và Lưu đều tạm khóa trong lúc Chờ duyệt để đảm bảo Giám đốc duyệt đúng phiên bản đã xem.</div>
            `
                      : q.status === "approved" || q.status === "sent"
                        ? `
              <strong>Báo giá đã ${q.status === "sent" ? "gửi khách hàng" : "được phê duyệt"} (Đã khóa chỉnh sửa):</strong> Hồ sơ <strong>${esc(q.quote_number)}</strong> đã bị khóa chỉnh sửa. Nếu cần điều chỉnh, vui lòng tạo <strong>Phiên bản mới (Revi +1)</strong>.
            `
                        : `
              <strong>Chế độ Chỉ xem (Quyền thao tác theo PIC):</strong> Người đảm trách (PIC) hiện tại của báo giá này là <strong>${esc(pplTop.picName)}</strong>${pplTop.picHandle ? ` (${esc(pplTop.picHandle)})` : ""}.
            `
            }
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
          ${
            q.id &&
            isDeleted &&
            (state.permissions.canDeleteQuote ||
              canApprove ||
              state.currentUser?.role === "admin")
              ? `
            <button class="btn btn-sm btn-primary" onclick="App.restoreQuote(${q.id})">
              ↺ Khôi phục báo giá
            </button>
          `
              : canWithdraw
                ? `
            <button class="btn btn-sm" style="background:#f59e0b;color:#fff;border-color:#d97706;white-space:nowrap;" onclick="App.withdrawQuoteFromApproval(${q.id})">
              ↺ Rút về Đang soạn
            </button>
          `
                : ""
          }
          ${
            canTransferPic
              ? `
            <button class="btn btn-sm btn-primary" style="background:#0369a1;border-color:#075985;" onclick="App.openTransferPicModal(${q.id})" title="Chuyển quyền phụ trách (PIC) sang Sales khác hoặc Giám đốc (ghi nhận người chuyển, người nhận và thời điểm)">
              ⇄ Chuyển PIC
            </button>
          `
              : ""
          }
          ${
            q.id && !isDeleted && !isPendingApproval
              ? `
            <button class="btn btn-sm btn-navy" onclick="App.createNewRevision(${q.id})">
              ${iconSvg("copy")} Tạo Bản Mới (Rev +1)
            </button>
          `
              : ""
          }
          </div>
        </div>
      `
          : ""
      }

      <div class="card" style="background: linear-gradient(90deg, #f8fafc 0%, #f0fdf4 100%); border-left: 5px solid var(--green);">
        <div class="row-between">
          <div>
            <div class="row" style="align-items:center; gap:8px; flex-wrap:wrap;">
              <h2 class="card-title" style="margin:0;">
                ${isBasic ? "Báo Giá Căn Bản" : "Báo Giá Chính Thức"}: <span style="color:var(--red)">${esc(q.quote_number)}</span>
              </h2>
              ${getQuoteTypeBadgeHtml(q)}
              ${
                isDeleted
                  ? '<span class="status-pill status-deleted">Đã xóa (Thùng rác)</span>'
                  : `<span class="status-pill status-${esc(q.status)}">${statusLabels[q.status] || q.status}</span>`
              }
              ${
                !isBasic &&
                (q.status === "approved" || q.status === "sent") &&
                q.approval_type === "self_approved"
                  ? '<span class="self-approved-badge">Giám đốc tự duyệt</span>'
                  : ""
              }
              ${
                showDirectorEditedTag
                  ? '<span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span>'
                  : ""
              }
              ${q.id ? `<span style="font-size:12px;color:var(--muted)">(ID: #${q.id} · Rev ${String(q.revision || 1).padStart(2, "0")} · v${Number(q.edit_version || 1)})</span>` : '<span class="tag-optional">Chưa lưu</span>'}
            </div>
            ${(() => {
              const ppl = resolveQuotePeople(q);
              const approvalDesc =
                q.approval_type === "director_edited_approved"
                  ? `Giám đốc chỉnh sửa và duyệt${ppl.approvedBy ? ` · ${esc(ppl.approvedBy)}` : ""}${ppl.approvedAt ? ` lúc ${esc(formatDateTimeVN(ppl.approvedAt))}` : ""}`
                  : q.approval_type === "self_approved"
                    ? `Giám đốc tự duyệt${ppl.approvedBy ? ` · ${esc(ppl.approvedBy)}` : ""}${ppl.approvedAt ? ` lúc ${esc(formatDateTimeVN(ppl.approvedAt))}` : ""}`
                    : `Đã duyệt${ppl.approvedBy ? ` bởi ${esc(ppl.approvedBy)}` : ""}${ppl.approvedAt ? ` lúc ${esc(formatDateTimeVN(ppl.approvedAt))}` : ""}`;
              return `
              <div style="font-size:12.5px; color:var(--muted); margin-top:4px; line-height:1.5;">
                <div>
                  Khách hàng: <strong>${esc(q.customer_name)}</strong> · Dự án: <strong>${esc(q.project_name || "—")}</strong>
                  ${q.updated_at ? ` · Cập nhật: <strong>${esc(formatDateTimeVN(q.updated_at))}</strong>${q.updated_by_name ? ` (${esc(q.updated_by_name)})` : ""}` : ""}
                </div>
                <div style="margin-top:2px;">
                  Người tạo: <strong style="color:#334155">${esc(ppl.creatorName)}</strong>${ppl.creatorHandle && !ppl.creatorName.startsWith("@") ? ` <span style="font-size:11.5px;">(${esc(ppl.creatorHandle)})</span>` : ""}
                  · Người đảm trách (PIC): <strong style="color:var(--navy)">${esc(ppl.picName)}</strong>
                  ${
                    isBasic
                      ? ' · <strong style="color:#0e7490">Không cần duyệt (Mộc nhỏ & Chữ ký người lập)</strong>'
                      : ` · Người duyệt: <strong>${esc(ppl.approverName)}</strong>${q.status === "approved" || q.status === "sent" ? ` <span style="color:var(--green);font-weight:700;">(${approvalDesc})</span>` : ""}`
                  }
                  ${
                    q.status === "sent" && (q.sent_date || q.sent_method)
                      ? ` · <span style="color:#1d4ed8;font-weight:700;">Đã gửi: ${esc(q.sent_method || "Đã gửi KH")}${q.sent_date ? ` (${esc(formatDateDMY(q.sent_date))})` : ""}</span>`
                      : ""
                  }
                  ${
                    isCancelled
                      ? ` · <span style="color:#b91c1c;font-weight:700;">Hủy bởi ${esc(q.cancelled_by_name || q.cancelled_by || "—")}${q.cancelled_at ? ` lúc ${esc(formatDateTimeVN(q.cancelled_at))}` : ""}${q.cancelled_reason ? ` — Lý do: ${esc(q.cancelled_reason)}` : ""}</span>`
                      : ""
                  }
                </div>
              </div>
            `;
            })()}
          </div>

          <div class="row">
            <label class="field" style="min-width: 230px;">
              Chuyển nhanh giữa các Báo giá đã lưu:
              <select onchange="App.loadQuotationById(this.value)">
                <option value="">-- Chọn báo giá (${state.quotations.length}) --</option>
                ${state.quotations
                  .map(
                    (sq) => `
                  <option value="${sq.id}" ${sq.id === q.id ? "selected" : ""}>
                    [${esc(sq.quote_number)}] ${esc(sq.customer_name)} (${fmtVnd(sq.total_after_tax)} đ)
                  </option>
                `,
                  )
                  .join("")}
              </select>
            </label>

            ${
              canEdit
                ? `
              <button class="btn btn-primary" onclick="App.saveActiveQuotation()">
                ${iconSvg("save")} ${isDirectorEmerg ? "Lưu" : "Lưu"}
              </button>
              ${
                !isBasic &&
                !canApprove &&
                (q.status === "draft" || q.status === "rejected" || !q.id)
                  ? `
                <button class="btn" style="background:#f59e0b;color:#fff;border-color:#d97706;" onclick="App.saveAndSubmitForApproval()" title="Lưu báo giá chính thức và gửi yêu cầu phê duyệt lên Giám đốc">
                  ${iconSvg("send")} Gửi Duyệt
                </button>
              `
                  : ""
              }
              ${
                !isBasic &&
                canApprove &&
                isCurrentPic &&
                !isDirectorEmerg &&
                (q.status === "draft" || q.status === "rejected" || !q.id)
                  ? `
                <button class="btn btn-primary" style="background:#0284c7;border-color:#0284c7;" onclick="App.saveAndSelfApproveQuotation()" title="Lưu và tự phê duyệt báo giá chính thức khi bạn là PIC (ghi lịch sử Giám đốc tự duyệt)">
                  ${iconSvg("checkCircle")} Tự Phê Duyệt
                </button>
              `
                  : ""
              }
              ${
                isDirectorEmerg
                  ? `
                <button class="btn btn-primary" style="background:#4f46e5;border-color:#4338ca;" onclick="App.directorSaveAndApproveQuotation()" title="Giám đốc lưu sửa trực tiếp (kèm lý do & danh sách thay đổi) và phê duyệt ngay báo giá Cần chỉnh sửa">
                  ${iconSvg("checkCircle")} Giám đốc chỉnh sửa và duyệt
                </button>
              `
                  : ""
              }
            `
                : canDirTakeover
                  ? `
              <button class="btn btn-primary" style="background:#4f46e5;border-color:#4338ca;" onclick="App.startDirectorTakeoverEdit()" title="Chuyển PIC sang bạn, gắn nhãn Giám đốc chỉnh sửa và duyệt, tự động khóa thao tác của Sales cũ và mở khóa sửa">
                ${iconSvg("edit")} Sửa (chuyển PIC sang tôi)
              </button>
            `
                  : `
              <button class="btn" disabled style="opacity:0.65;cursor:not-allowed;"
                      title="${isDeleted ? "Báo giá đã bị xóa" : isCancelled ? "Báo giá đã bị hủy" : isSuperseded ? "Báo giá đã bị thay thế (chỉ đọc)" : isPendingApproval ? "Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn" : q.status === "approved" || q.status === "sent" ? "Báo giá đã duyệt/gửi KH không được chỉnh sửa trực tiếp (kể cả Admin)" : `Quyền thao tác thuộc về PIC hiện tại: ${esc(pplTop.picName)}${pplTop.picHandle ? ` (${esc(pplTop.picHandle)})` : ""}`}">
                ${iconSvg("lock")} ${isDeleted ? "Đã xóa" : isCancelled ? "Đã hủy" : isSuperseded ? "Đã thay thế" : isPendingApproval ? "Chờ duyệt (Khóa sửa)" : q.status === "approved" || q.status === "sent" ? "Khóa sửa" : "Chỉ xem"}
              </button>
            `
            }
            ${
              canTransferPic
                ? `
              <button class="btn" style="background:#e0f2fe;color:#0369a1;border-color:#7dd3fc;font-weight:700;" onclick="App.openTransferPicModal(${q.id})" title="Chuyển quyền phụ trách (PIC) sang Sales khác hoặc Giám đốc (ghi rõ người chuyển, người nhận và thời điểm)">
                ⇄ Chuyển PIC
              </button>
            `
                : ""
            }
            ${
              canWithdraw
                ? `
              <button class="btn" style="background:#f59e0b;color:#fff;border-color:#d97706;" onclick="App.withdrawQuoteFromApproval(${q.id})" title="Rút báo giá từ Chờ duyệt về Đang soạn để chỉnh sửa (ghi lịch sử & thông báo Giám đốc)">
                ↺ Rút về Đang soạn
              </button>
            `
                : ""
            }
            ${
              canSendBasic
                ? `
              <button class="btn" style="background:#0891b2;color:#fff;border-color:#0e7490;" onclick="App.sendBasicQuote(this)" title="Xuất file PDF Báo giá căn bản (mộc nhỏ, chữ ký người lập, không watermark), ghi nhận Đã gửi và thông báo Giám đốc">
                ${iconSvg("send")} Gửi báo giá
              </button>
            `
                : ""
            }
            ${
              q.id && !isDeleted && !isPendingApproval
                ? `
              <button class="btn btn-navy" onclick="App.createNewRevision(${q.id})" title="Tạo phiên bản chỉnh sửa mới (-02, -03); bản hiện tại chuyển sang Đã thay thế (chỉ đọc)">
                ${iconSvg("copy")} Tạo Bản Mới (Rev +1)
              </button>
            `
                : ""
            }
            ${
              !isBasic &&
              q.id &&
              !isDeleted &&
              canApprove &&
              q.status === "pending_approval"
                ? `
              <button class="btn btn-primary" style="background:#0284c7;border-color:#0284c7" onclick="App.changeQuoteStatus(${q.id}, 'approved')">
                ${iconSvg("checkCircle")} Phê Duyệt Báo Giá
              </button>
              <button class="btn btn-danger" onclick="App.changeQuoteStatus(${q.id}, 'rejected')" title="Trả lại báo giá yêu cầu Sales chỉnh sửa">
                ${iconSvg("x")} Yêu Cầu Sửa
              </button>
            `
                : ""
            }
            ${
              canMarkSentOfficial
                ? `
              <button class="btn" style="background:#2563eb;color:#fff;border-color:#1d4ed8;" onclick="App.openMarkSentModal(${q.id})" title="Đánh dấu báo giá chính thức đã gửi KH (ghi ngày gửi và cách gửi: Email / Zalo / Giấy)">
                ${iconSvg("mail")} Đánh dấu Đã gửi KH
              </button>
            `
                : ""
            }
            ${
              canCancel
                ? `
              <button class="btn btn-danger" onclick="App.openCancelQuoteModal(${q.id})" title="Hủy báo giá đã duyệt/đã gửi (bắt buộc nhập lý do, giữ bản ghi trong danh sách)">
                ${iconSvg("x")} Hủy báo giá
              </button>
            `
                : ""
            }
            ${
              q.id
                ? `
              <button class="btn" onclick="App.openQuoteHistoryModal(${q.id})" title="Xem lịch sử chỉnh sửa, phê duyệt, xóa/hủy của báo giá này">
                ${iconSvg("clock")} Lịch sử
              </button>
            `
                : ""
            }
            <button class="btn btn-navy ${!expState.allowed ? "btn-export-locked" : ""}"
                    onclick="App.showTab('print')"
                    title="${expState.allowed ? "Xem trước bản in / Xuất PDF, Word, Excel" : esc(expState.reason)}">
              ${iconSvg("printer")} ${expState.allowed ? "In / PDF" : "Xem Bản In"}
            </button>
          </div>
        </div>
      </div>

      <fieldset class="quote-edit-fieldset" ${!canEdit ? "disabled" : ""}>
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">1. Thông Tin Hành Chính, Khách Hàng & Dự Án</h3>
          <span style="font-size:12px;color:var(--muted)">
            ${isBasic ? "Báo giá căn bản: gửi khách ngay, mộc nhỏ, chữ ký người lập, không watermark" : "Báo giá chính thức: cần Giám đốc phê duyệt trước khi xuất PDF/Excel"}
          </span>
        </div>

        <div class="grid-4" style="margin-bottom: 12px;">
          <label class="field">
            Loại báo giá
            <select onchange="App.onChangeQuoteFlowType(this.value)" ${q.status !== "draft" && q.id ? "disabled" : ""}>
              <option value="basic" ${isBasic ? "selected" : ""}>Báo giá căn bản (Gửi ngay, không cần duyệt)</option>
              <option value="detailed" ${!isBasic ? "selected" : ""}>Báo giá chính thức (Cần Giám đốc duyệt)</option>
            </select>
          </label>
          <label class="field">
            Số báo giá (Mã - Revision)
            <input type="text" value="${esc(q.quote_number)}" oninput="App.updateQField('quote_number', this.value)">
          </label>
          <label class="field">
            Ngày báo giá
            <input type="date" value="${esc(q.quote_date)}" oninput="App.updateQField('quote_date', this.value)">
          </label>
          <label class="field">
            Tiêu đề biểu mẫu (Song ngữ)
            <select onchange="App.updateQField('doc_title', this.value)">
              <option value="御見積 BÁO GIÁ" ${q.doc_title === "御見積 BÁO GIÁ" ? "selected" : ""}>御見積 BÁO GIÁ (Tiêu chuẩn)</option>
              <option value="御見積 BÁO GIÁ BƠM KYOWA" ${q.doc_title === "御見積 BÁO GIÁ BƠM KYOWA" ? "selected" : ""}>御見積 BÁO GIÁ BƠM KYOWA (Mẫu Bơm)</option>
              <option value="御見積 BÁO GIÁ QUẠT KYOWA" ${q.doc_title === "御見積 BÁO GIÁ QUẠT KYOWA" ? "selected" : ""}>御見積 BÁO GIÁ QUẠT KYOWA (Mẫu Quạt)</option>
            </select>
          </label>
          <label class="field">
            Thời gian đặt hàng (納期 - Ngày)
            <input type="number" value="${esc(q.lead_time_days)}" oninput="App.updateQField('lead_time_days', Number(this.value)); App.updateTermField('delivery_days', Number(this.value));">
          </label>
        </div>

        <div class="grid-2">
          <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid var(--border);">
            <strong style="color:var(--red); display:block; margin-bottom:8px;">THÔNG TIN KHÁCH HÀNG</strong>
            <div class="grid-2" style="gap:10px;">
              <label class="field" style="grid-column: 1 / -1;">
                Tên công ty Khách hàng
                <input type="text" value="${esc(q.customer_name)}" oninput="App.updateQField('customer_name', this.value)">
              </label>
              <label class="field" style="grid-column: 1 / -1;">
                住所 Địa chỉ khách hàng
                <input type="text" value="${esc(q.customer_address)}" oninput="App.updateQField('customer_address', this.value)">
              </label>
              <label class="field">
                電話番号 Điện thoại
                <input type="text" value="${esc(q.customer_phone)}" oninput="App.updateQField('customer_phone', this.value)">
              </label>
              <label class="field">
                連絡先 Liên hệ (Mr./Mrs.)
                <input type="text" value="${esc(q.customer_contact)}" oninput="App.updateQField('customer_contact', this.value)">
              </label>
              <label class="field">
                プロジェクト Dự Án
                <input type="text" value="${esc(q.project_name)}" oninput="App.updateQField('project_name', this.value)">
              </label>
              <label class="field">
                設置先 Nơi lắp đặt
                <input type="text" value="${esc(q.install_location)}" oninput="App.updateQField('install_location', this.value)">
              </label>
            </div>
          </div>

          <div style="background:#f0f4fa; padding:12px; border-radius:8px; border:1px solid var(--border);">
            <strong style="color:var(--navy); display:block; margin-bottom:8px;">KYOWA KAKO VIET NAM CO., LTD</strong>
            <div class="grid-2" style="gap:10px;">
              <label class="field" style="grid-column: 1 / -1;">
                住所 Địa chỉ nhà máy KKVN
                <select onchange="App.updateQField('kkvn_address', this.value)">
                  <option value="KCN Hòa Bình, Xã Thủ Thừa. Tỉnh Tây Ninh" ${q.kkvn_address.includes("Tây Ninh") ? "selected" : ""}>KCN Hòa Bình, Xã Thủ Thừa. Tỉnh Tây Ninh</option>
                  <option value="KCN Hòa Bình, Huyện Thủ Thừa. Tỉnh Long An" ${q.kkvn_address.includes("Long An") ? "selected" : ""}>KCN Hòa Bình, Huyện Thủ Thừa. Tỉnh Long An</option>
                </select>
              </label>
              ${(() => {
                const approverUsers = (state.users || []).filter(
                  (u) =>
                    Number(u.is_active ?? 1) !== 0 &&
                    (u.role === "admin" ||
                      u.role === "manager" ||
                      u.permissions?.canApproveQuote),
                );
                const curName = String(q.approver_name || "")
                  .trim()
                  .toLowerCase();
                const matchedApprover =
                  !q._customApprover &&
                  approverUsers.find(
                    (u) =>
                      String(u.full_name || "")
                        .trim()
                        .toLowerCase() === curName,
                  );
                const showCustomInput = Boolean(
                  q._customApprover || (!matchedApprover && curName),
                );

                return `
                  <label class="field">
                    承認者 Người duyệt (Chọn Admin / Giám đốc / Quản lý)
                    <select id="approverUserSelect" onchange="App.onSelectApproverUser(this.value)">
                      ${approverUsers
                        .map((u) => {
                          const roleNote =
                            u.role === "admin"
                              ? "Admin / Giám Đốc"
                              : u.role === "manager"
                                ? "Quản lý KD"
                                : "Có quyền duyệt";
                          return `
                          <option value="${u.id}" ${matchedApprover && matchedApprover.id === u.id ? "selected" : ""}>
                            ${esc(u.full_name)} (${roleNote})${u.phone ? ` · ${esc(u.phone)}` : ""}
                          </option>
                        `;
                        })
                        .join("")}
                      <option value="__custom__" ${showCustomInput ? "selected" : ""}>+ Tùy chỉnh tên người duyệt khác...</option>
                    </select>
                    <input type="text" id="approverNameCustomInput"
                           style="margin-top:4px; display:${showCustomInput ? "block" : "none"};"
                           value="${esc(q.approver_name || "")}"
                           placeholder="Nhập họ tên người duyệt..."
                           oninput="App.updateQField('approver_name', this.value)">
                  </label>
                  <label class="field">
                    SĐT Người duyệt
                    <input type="text" id="approverPhoneInput" value="${esc(q.approver_phone || "")}"
                           oninput="App.updateQField('approver_phone', this.value)">
                  </label>
                `;
              })()}
              ${(() => {
                const activeUsers = (state.users || []).filter(
                  (u) => Number(u.is_active ?? 1) !== 0,
                );
                const curPicUser = resolveQuotePicUsername(q);
                const curPic = String(q.pic_name || "")
                  .trim()
                  .toLowerCase();
                const matchedPic =
                  activeUsers.find(
                    (u) =>
                      curPicUser &&
                      String(u.username || "")
                        .trim()
                        .toLowerCase() === curPicUser,
                  ) ||
                  activeUsers.find(
                    (u) =>
                      String(u.full_name || "")
                        .trim()
                        .toLowerCase() === curPic,
                  );
                const canChangeInitialPic =
                  !q.id && (canApprove || state.currentUser?.role === "admin");

                return `
                  <label class="field">
                    担当者 Người đảm trách (PIC)
                    <select id="picUserSelect" onchange="App.onSelectPicUser(this.value)" ${!canChangeInitialPic ? "disabled" : ""}>
                      ${activeUsers
                        .map((u) => {
                          const rLabel =
                            u.role === "admin"
                              ? "Admin"
                              : u.role === "manager"
                                ? "Quản lý KD"
                                : "Sale";
                          return `
                          <option value="${u.id}" ${matchedPic && matchedPic.id === u.id ? "selected" : ""}>
                            ${esc(u.full_name)} (${rLabel})${u.phone ? ` · ${esc(u.phone)}` : ""}
                          </option>
                        `;
                        })
                        .join("")}
                      ${
                        !matchedPic && q.pic_name
                          ? `<option value="__legacy__" selected>${esc(q.pic_name)}</option>`
                          : ""
                      }
                    </select>
                    ${
                      q.id
                        ? `<div style="font-size:11px;color:var(--muted);margin-top:3px;">Quyền thao tác theo PIC. Giám đốc dùng nút <strong>⇄ Chuyển PIC</strong> ở thanh công cụ để bàn giao (ghi đầy đủ lịch sử).</div>`
                        : ""
                    }
                  </label>
                  <label class="field">
                    SĐT Người đảm trách
                    <input type="text" id="picPhoneInput" value="${esc(q.pic_phone || "")}"
                           oninput="App.updateQField('pic_phone', this.value)">
                  </label>
                `;
              })()}
              <label class="field">
                Con dấu & Chữ ký
                <select onchange="App.updateQField('stamp_type', this.value)">
                  <option value="longan" ${q.stamp_type === "longan" ? "selected" : ""}>Mộc đỏ Long An + Chữ ký Nguyễn Bảo Trường</option>
                  <option value="tayninh" ${q.stamp_type === "tayninh" ? "selected" : ""}>Mộc đỏ Tây Ninh + Chữ ký Nguyễn Bảo Trường</option>
                  <option value="none" ${q.stamp_type === "none" ? "selected" : ""}>Không hiển thị con dấu (Đóng dấu tươi sau khi in)</option>
                </select>
              </label>
              <label class="field">
                Người ký đại diện Phòng KD
                <input type="text" value="${esc(q.signer_name || "NGUYỄN BẢO TRƯỜNG")}" oninput="App.updateQField('signer_name', this.value)">
              </label>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">2. Phí Quản Lý/Thiết Kế, Nạp Hệ Tháp Theo Khu Vực & Thêm Nhanh Thiết Bị</h3>
        </div>

        <div class="target-area-bar">
          <div class="row" style="align-items:center; gap:8px; flex:1; min-width:260px;">
            <strong style="color:var(--navy); white-space:nowrap;">Khu vực / Nhóm:</strong>
            <select id="quickAddTargetSectionSelect" style="flex:1; min-width:200px; font-weight:700; color:var(--navy);"
                    onchange="App.setQuickAddTargetSection(this.value)">
              ${secList
                .map((sec, idx) => {
                  const optLetter = getSectionLetterPrefix(sec, idx);
                  return `
                <option value="${idx}" ${idx === targetSecIdx ? "selected" : ""}>
                  [${optLetter}] ${esc(sec.title || sec.code || `Khu vực ${optLetter}`)} (${(sec.items || []).filter((x) => x.included !== false && !isSystemHeaderItem(x)).length} mục)
                </option>
              `;
                })
                .join("")}
            </select>
          </div>
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-sm btn-navy" onclick="App.addSection()">
              + Tạo Khu vực / Nhóm mới
            </button>
          </div>
        </div>

        <div class="grid-2" style="margin-bottom: 12px;">
          ${(() => {
            const mgmtInfo = computeMgmtFeeAmounts(q);
            const mgmtPct = mgmtInfo.pct;
            return `
              <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid var(--border);">
                <div class="row-between" style="margin-bottom:6px; gap:6px;">
                  <strong style="color:var(--navy);">Phí "Quản lý, thiết kế, vận hành" (<span id="mgmtFeePctTitle">${mgmtPct}</span>%)</strong>
                  <div style="display:flex; align-items:center; gap:4px; background:#fff; padding:3px 8px; border-radius:6px; border:1px solid #93c5fd;">
                    <span style="font-size:12px; font-weight:700; color:var(--navy);">Mức phí:</span>
                    <input type="number" id="mgmtFeePercentInput" class="num" min="0" max="100" step="0.1"
                           style="width:62px; padding:3px 6px; font-weight:700; color:var(--navy); border:1px solid #cbd5e1;"
                           value="${mgmtPct}"
                           title="Mặc định 5% trên tổng thiết bị sản xuất của TẤT CẢ các hệ/khu vực"
                           onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                           oninput="App.onMgmtFeePercentInput(this.value, this)"
                           onblur="App.onMgmtFeePercentBlur(this)">
                    <span style="font-size:12.5px; font-weight:700; color:var(--navy);">%</span>
                  </div>
                </div>
                <div class="row-between" style="margin-bottom:6px; gap:6px; flex-wrap:wrap;">
                  <div class="row" style="gap:4px;">
                    ${[0, 3, 5, 8, 10]
                      .map(
                        (pct) => `
                      <button type="button" class="btn btn-sm ${Number(mgmtPct) === pct ? "btn-navy" : ""}"
                              id="mgmtPctBtn-${pct}"
                              style="padding:2px 7px; font-size:11.5px;"
                              onclick="App.setQuickMgmtFeePercent(${pct})">
                        ${pct}%
                      </button>
                    `,
                      )
                      .join("")}
                  </div>
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;color:var(--navy);cursor:pointer;">
                    <input type="checkbox" ${autoCalcMgmt ? "checked" : ""} onchange="App.toggleAutoCalcMgmt(this.checked)">
                    Tự động tính lại khi đổi thiết bị
                  </label>
                </div>
                <div id="mgmtFeeCalcHint" style="font-size:11.5px; font-weight:700; color:var(--green); margin-bottom:8px; background:#f0fdf4; padding:4px 8px; border-radius:5px; border:1px solid #bbf7d0;">
                  = ${mgmtPct}% × ${fmtVnd(mgmtInfo.prodBaseSum)} đ (tổng thiết bị ${mgmtInfo.areaCount > 1 ? `${mgmtInfo.areaCount} khu vực` : "sản xuất"}) = ${fmtVnd(mgmtInfo.base)} đ
                </div>
                <select style="width:100%" onchange="App.handleMgmtFeeModeChange(this.value)">
                  <option value="separate_to_b" ${q.mgmt_fee_mode !== "included_in_a" ? "selected" : ""}>1. Tách sang mục B</option>
                  <option value="included_in_a" ${q.mgmt_fee_mode === "included_in_a" ? "selected" : ""}>2. Gộp chung trong mục Sản xuất A</option>
                </select>
               
              </div>
            `;
          })()}

          <div style="background:#f0f9ff; padding:12px; border-radius:8px; border:1px solid #bae6fd;">
            <strong style="color:var(--navy); display:block; margin-bottom:6px;">Chọn & Nạp Hệ Tháp cho Khu vực</strong>
            <div class="grid-3" style="gap:6px; margin-bottom:8px;">
              <label class="field">
                Dòng sản phẩm
                <select onchange="App.setQuickTowerProdLine(this.value)">
                  ${productLines.map((pl) => `<option value="${esc(pl)}" ${pl === state.quickTowerProdLine ? "selected" : ""}>${esc(pl)}</option>`).join("")}
                </select>
              </label>
              <label class="field">
                Model tháp
                <select onchange="App.setQuickTowerModelCode(this.value)">
                  ${quickTowerModels.map((m) => `<option value="${esc(m.model_code)}" ${String(m.model_code) === String(state.quickTowerModelCode) ? "selected" : ""}>M${esc(m.model_code)} (${m.flow_rate} m³/m · ${fmtVnd(m.total_base)}đ)</option>`).join("")}
                </select>
              </label>
              <label class="field">
                Kiểu nạp
                <select onchange="App.setQuickTowerInsertMode(this.value)">
                  <option value="itemized" ${state.quickTowerInsertMode === "itemized" ? "selected" : ""}>Tách 5 hạng mục</option>
                  <option value="tower_bundle" ${state.quickTowerInsertMode === "tower_bundle" ? "selected" : ""}>Gộp 1 Set</option>
                </select>
              </label>
            </div>
            <div class="row" style="gap:6px;">
              <button type="button" class="btn btn-sm btn-primary" onclick="App.insertTowerIntoSection(${targetSecIdx})">
                + Nạp Hệ tháp vào Khu vực [${targetSecLetter}]
              </button>
              <button type="button" class="btn btn-sm btn-navy" onclick="App.addNewAreaWithTower()">
                + Tạo Khu vực mới kèm Hệ tháp này
              </button>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid var(--border);">
            <strong style="color:var(--navy); display:block; margin-bottom:6px;">Thêm Thiết bị đo & Option vào Khu vực [${targetSecLetter}]</strong>
            <div class="quick-add-row">
              <select id="quickAddInstSelect" onchange="App.setQuickAddSelection('quickAddInstSelect', this.value)">
                ${instrumentsAndOptions
                  .map(
                    (eq) => `
                  <option value="${eq.id}" ${String(eq.id) === String(state.quickAddSelectedIds?.quickAddInstSelect || "") ? "selected" : ""}>
                    ${eq.is_default_included ? "[MẶC ĐỊNH THEO THÁP] " : "[+ OPTION] "}
                    ${esc(eq.name_vi)} — ${eq.base_price ? fmtVnd(eq.base_price) + " đ" : "Chưa có giá"}
                  </option>
                `,
                  )
                  .join("")}
              </select>
              <button class="btn btn-sm btn-primary" onclick="App.quickAddEquipment('quickAddInstSelect')">
                + Thêm vào KV [${targetSecLetter}]
              </button>
            </div>
          </div>

          <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid var(--border);">
            <strong style="color:var(--navy); display:block; margin-bottom:6px;">Thêm nhanh Quạt / Bơm lẻ & Dịch vụ vào Khu vực [${targetSecLetter}]</strong>
            <div class="quick-add-row" style="margin-bottom:6px;">
              <select id="quickAddFanPumpSelect" onchange="App.setQuickAddSelection('quickAddFanPumpSelect', this.value)">
                ${standaloneFansPumps
                  .map(
                    (eq) => `
                  <option value="${eq.id}" ${String(eq.id) === String(state.quickAddSelectedIds?.quickAddFanPumpSelect || "") ? "selected" : ""}>[${eq.category.toUpperCase()}] ${esc(eq.name_vi)} — ${fmtVnd(eq.base_price)} đ</option>
                `,
                  )
                  .join("")}
              </select>
              <button class="btn btn-sm btn-navy" onclick="App.quickAddEquipment('quickAddFanPumpSelect')">
                + Thêm TB
              </button>
            </div>
            <div class="quick-add-row">
              <select id="quickAddServiceSelect" onchange="App.setQuickAddSelection('quickAddServiceSelect', this.value)">
                ${serviceCatalog
                  .map(
                    (eq) => `
                  <option value="${eq.id}" ${String(eq.id) === String(state.quickAddSelectedIds?.quickAddServiceSelect || "") ? "selected" : ""}>[DỊCH VỤ] ${esc(eq.name_vi)} — ${fmtVnd(eq.base_price)} đ</option>
                `,
                  )
                  .join("")}
              </select>
              <button class="btn btn-sm btn-primary" onclick="App.quickAddEquipment('quickAddServiceSelect')">
                + Thêm DV
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">3. Chi Tiết Các Hạng Mục Báo Giá, Hiển Thị Giá & Điều Chỉnh Thương Lượng</h3>
          <div class="row">
            <button class="btn btn-sm btn-navy" onclick="App.addSection()">
              + Thêm Nhóm / Khu Vực Mới (A., B., C., D....)
            </button>
          </div>
        </div>

        <div class="display-mode-bar">
          <div class="cfg-pill-group">
            <span class="cfg-pill-label">Chế độ hiển thị giá gửi khách:</span>
            <button type="button" class="btn btn-sm ${priceDisplayMode === "itemized" ? "btn-navy" : ""}"
                    onclick="App.setQuotePriceDisplayMode('itemized')" title="Hiển thị đơn giá & thành tiền riêng từng thiết bị (Mã 08)">
              Chi tiết từng thiết bị
            </button>
            <button type="button" class="btn btn-sm ${priceDisplayMode === "per_section" ? "btn-navy" : ""}"
                    onclick="App.setQuotePriceDisplayMode('per_section')" title="Mỗi hệ / khu vực hiển thị 1 giá trọn gói, ẩn giá từng thiết bị bên trong (Mã 06)">
              1 giá từng hệ / khu vực
            </button>
            <button type="button" class="btn btn-sm ${priceDisplayMode === "single_total" ? "btn-navy" : ""}"
                    onclick="App.setQuotePriceDisplayMode('single_total')" title="Liệt kê toàn bộ thiết bị nhưng chỉ hiện 1 giá tổng duy nhất (Mã 06)">
              1 giá tổng toàn bộ
            </button>
            <button type="button" class="btn btn-sm ${priceDisplayMode === "custom_groups" ? "btn-navy" : ""}"
                    onclick="App.setQuotePriceDisplayMode('custom_groups')" title="Gộp các mục bất kỳ thành 1 nhóm giá (VD: 1+3+5), tách riêng các mục còn lại (Mã 07)">
              Gộp nhóm linh hoạt
            </button>
          </div>

          <div class="cfg-pill-group">
            <span class="cfg-pill-label">${iconSvg("doc")} Thông số gửi khách:</span>
            <button type="button" class="btn btn-sm ${specDetailLevel === "basic" ? "btn-navy" : ""}"
                    onclick="App.setQuoteSpecDetailLevel('basic')" title="Báo giá cơ bản: ẩn kW, 3 pha, 380V, 50Hz, 4P, IE3 (Mã 11)">
              Cơ bản (Gọn)
            </button>
            <button type="button" class="btn btn-sm ${specDetailLevel === "detailed" ? "btn-navy" : ""}"
                    onclick="App.setQuoteSpecDetailLevel('detailed')" title="Hiển thị đầy đủ toàn bộ thông số kỹ thuật gốc">
              Chi tiết (Đầy đủ)
            </button>
          </div>
        </div>

        ${
          priceDisplayMode === "custom_groups"
            ? `
          <div class="custom-group-toolbar">
            <div class="row" style="align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="color:#1d4ed8;">${iconSvg("link")} Gộp nhóm linh hoạt (Mã 07):</strong>
              <span>Đã chọn <strong id="groupSelCount">${(state.selectedGroupItemKeys || []).length}</strong> mục</span>
              <input type="text" id="customGroupNameInput" style="width:240px;padding:4px 8px;font-size:12.5px;"
                     value="${esc(state.customGroupNameInput || "")}"
                     placeholder="Nhập tên nhóm gộp (VD: Gói thiết bị chính)..."
                     oninput="App.setCustomGroupNameInput(this.value)">
              <button type="button" class="btn btn-sm btn-primary" onclick="App.mergeSelectedItemsIntoGroup()">
                ${iconSvg("link")} Gộp mục đã chọn thành 1 giá
              </button>
              <button type="button" class="btn btn-sm" onclick="App.ungroupSelectedItems()">
                ${iconSvg("unlink")} Tách khỏi nhóm
              </button>
              ${
                existingGroupNames.length > 0
                  ? `
                <span style="font-size:11.5px;color:#475569;">Nhóm hiện có: ${existingGroupNames.map((gn) => `<span class="tag-group-pill">${esc(gn)}</span>`).join(" ")}</span>
              `
                  : ""
              }
            </div>
          </div>
        `
            : ""
        }

        ${(() => {
          const allItems = (q.sections || [])
            .flatMap((s) => s.items || [])
            .filter((x) => x.included !== false && !isSystemHeaderItem(x));
          const firstFactor =
            allItems.length > 0 ? Number(allItems[0].adjustment ?? 1) : 1;
          const isUniform =
            allItems.length > 0 &&
            allItems.every(
              (it) =>
                Math.abs(Number(it.adjustment ?? 1) - firstFactor) < 0.0001,
            );
          const bulkVal = isUniform ? firstFactor : (q.bulk_factor ?? 1);
          return `
            <div style="background: linear-gradient(90deg, #f8fafc 0%, #eff6ff 100%); border: 1.5px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
              <div class="row-between" style="flex-wrap: wrap; gap: 12px;">
                <div>
                  <div class="row" style="align-items: center; gap: 8px; margin-bottom: 4px;">
                    <strong style="color: var(--navy); font-size: 13.5px;">${iconSvg("sliders")} Điều Chỉnh Hệ Số Chênh Lệch Giá (Đơn giá = Giá gốc × Hệ số)</strong>
                    <span id="bulkFactorStatusBadge" class="status-pill ${isUniform ? "status-approved" : "status-pending_approval"}" style="font-size: 11.5px;">
                      ${isUniform ? `Đang đồng bộ tất cả: ×${firstFactor}` : "Đang tùy chỉnh riêng từng hạng mục"}
                    </span>
                  </div>
                </div>

                <div class="row" style="align-items: center; gap: 8px; flex-wrap: wrap;">
                  <div class="bulk-factor-box">
                    <span style="font-size: 12.5px; font-weight: 700; color: var(--navy);">Hệ số tất cả: ×</span>
                    <input type="number" id="bulkFactorInput" class="num" min="0" step="0.01"
                           style="width: 82px; padding: 4px 6px; font-weight: 700; color: var(--navy); border: 1px solid #cbd5e1;"
                           value="${bulkVal}"
                           onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                           oninput="App.applyBulkFactorToAll(this.value, this, false)"
                           onblur="App.handleBulkFactorBlur(this)">
                    <button type="button" class="btn btn-sm btn-primary"
                            onclick="App.applyBulkFactorToAll(document.getElementById('bulkFactorInput')?.value, document.getElementById('bulkFactorInput'), true)">
                      Áp dụng tất cả
                    </button>
                  </div>
                  <div class="row" style="gap: 4px;">
                    <button type="button" class="btn btn-sm" style="padding: 4px 7px; font-size: 11.5px; font-weight: 700;" onclick="App.setQuickBulkFactor(1)" title="Đưa tất cả về Giá gốc cơ bản (×1)">×1.0 (Gốc)</button>
                    <button type="button" class="btn btn-sm" style="padding: 4px 7px; font-size: 11.5px;" onclick="App.setQuickBulkFactor(1.05)" title="Tăng 5% toàn bộ">×1.05</button>
                    <button type="button" class="btn btn-sm" style="padding: 4px 7px; font-size: 11.5px;" onclick="App.setQuickBulkFactor(1.1)" title="Tăng 10% toàn bộ">×1.1</button>
                    <button type="button" class="btn btn-sm" style="padding: 4px 7px; font-size: 11.5px;" onclick="App.setQuickBulkFactor(1.15)" title="Tăng 15% toàn bộ">×1.15</button>
                    <button type="button" class="btn btn-sm" style="padding: 4px 7px; font-size: 11.5px;" onclick="App.setQuickBulkFactor(1.2)" title="Tăng 20% toàn bộ">×1.2</button>
                  </div>
                </div>
              </div>
            </div>
          `;
        })()}

        ${(q.sections || [])
          .map((sec, sIdx) => {
            const isActiveTarget = sIdx === targetSecIdx;
            const secLetter = getSectionLetterPrefix(sec, sIdx);
            const secInstInfo = getSectionDefaultInstInfo(sec);
            return `
          <div class="${isActiveTarget ? "sec-card-active-target" : ""}" style="border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 16px; background: #fff;">
            <div class="row-between sec-header-bar">
              <div class="row sec-header-fields">
                <label class="field sec-title-field">
                  Tiêu đề Nhóm / Phân khu [${secLetter}]
                  <input type="text" value="${esc(sec.title)}" placeholder="VD: ${secLetter}./ Khu vực ${secLetter} - Tháp FSD 0.5..."
                         oninput="App.updateSectionField(${sIdx}, 'title', this.value)">
                </label>
                <label class="field sec-sublabel-field">
                  Nhãn dòng Tổng nhóm
                  <input type="text" value="${esc(sec.subtotalLabel || "")}" placeholder="VD: TOTAL (${secLetter})"
                         oninput="App.updateSectionField(${sIdx}, 'subtotalLabel', this.value)">
                </label>
                <label class="sec-subcheck-label">
                  <input type="checkbox" ${sec.showSubtotal ? "checked" : ""}
                         onchange="App.updateSectionField(${sIdx}, 'showSubtotal', this.checked)">
                  Hiện Tổng nhóm
                </label>
              </div>
              <div class="row" style="gap:6px;">
                
                <button type="button" class="btn btn-sm ${isActiveTarget ? "btn-navy" : ""}"
                        onclick="App.setQuickAddTargetSection(${sIdx})"
                        title="Chọn nhóm này làm điểm đến cho bộ công cụ thêm nhanh thiết bị & nạp hệ tháp ở trên">
                  ${isActiveTarget ? " Đang chọn thêm nhanh" : " Chọn thêm nhanh"}
                </button>
                <button type="button" class="btn btn-sm" style="border-color:#93c5fd;color:#1d4ed8;background:#eff6ff;"
                        onclick="App.addSystemHeaderItem(${sIdx})"
                        title="Thêm dòng tiêu đề phân tách từng hệ tháp theo nhóm [${secLetter}] (VD: ${secLetter}1, ${secLetter}2 hoặc ${secLetter}.1, ${secLetter}.2)">
                  + Tiêu Đề Hệ
                </button>
                
                <button class="btn btn-sm btn-primary" onclick="App.addBlankItem(${sIdx})">
                  + Thêm Hạng Mục
                </button>
                
                ${
                  q.sections.length > 1
                    ? `
                  <button class="btn btn-sm btn-danger" onclick="App.removeSection(${sIdx})" title="Xóa nhóm này">
                    Xóa
                  </button>
                `
                    : ""
                }
              </div>
            </div>

            ${
              secInstInfo.hasTower
                ? `
              <div class="sec-default-strip">
                <div>
                  ${sec.model_ref ? `<strong>${esc(sec.model_ref.product_line)} - Model ${esc(sec.model_ref.model_code)}</strong> · ` : ""}
                  <strong>TB mặc định đi kèm:</strong>
                  ${secInstInfo.defaults
                    .map((d) =>
                      d.isIncluded
                        ? `<span class="tag-included" style="font-size:11px;">${esc(d.name_vi)} x${d.default_qty || 1}</span>`
                        : `<span class="tag-excluded" style="font-size:11px;">Đã bỏ: ${esc(d.name_vi)}</span>`,
                    )
                    .join(" ")}
                </div>
                <span style="font-weight:700; color:var(--navy);">Option / TB thêm: ${secInstInfo.optionCount} mục</span>
              </div>
            `
                : ""
            }

            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width:98px" class="c" title="Bỏ tích để không báo giá; nhập dạng ${secLetter}1 hoặc ${secLetter}.1 rồi Enter để chuyển thành Tiêu đề Hệ; hoặc dùng ▲▼ để đổi thứ tự dòng">STT 
                        <button type="button"
                          style="background: transparent; border: none; padding: 0; margin-left: 4px; cursor: pointer; font-size: inherit; color: inherit;"
                          onclick="App.resetSectionStt(${sIdx})"
                          title="Đánh lại STT tự động 1, 2, 3... theo từng hệ trong nhóm này">
                          ↻
                        </button>
                    </th>
                    ${priceDisplayMode === "custom_groups" ? '<th style="width:36px" class="c" title="Chọn nhiều dòng để gộp thành 1 nhóm giá">Gộp</th>' : ""}
                    <th style="width:118px; min-width:110px;">Tên tiếng Nhật</th>
                    <th style="min-width:290px;">Tên hạng mục & Thông số / Cấu hình đi kèm</th>
                    <th style="width:76px" class="c">Đơn vị</th>
                    <th style="width:62px" class="r">SL</th>
                    ${showCost ? '<th style="width:120px" class="r cost-col">Giá Cost (VND)</th>' : ""}
                    <th style="width:125px" class="r">Giá gốc cơ bản</th>
                    <th style="width:125px" class="r" title="Hệ số nhân điều chỉnh cho từng hạng mục (Đơn giá = Giá gốc × Hệ số)">Chênh lệch</th>
                    <th style="width:130px" class="r">Đơn giá sau ĐC</th>
                    <th style="width:130px" class="r">Thành tiền</th>
                    <th style="width:105px">Ghi chú</th>
                    <th style="width:44px" class="c">Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  ${(sec.items || [])
                    .map((it, iIdx) => {
                      const isIncluded = it.included !== false;
                      const isFirstRow = iIdx === 0;
                      const isLastRow = iIdx === (sec.items || []).length - 1;
                      if (isSystemHeaderItem(it)) {
                        const rightSpan = showCost ? 8 : 7;
                        return `
                      <tr class="system-header-edit-row ${isIncluded ? "" : "row-excluded"}">
                        <td class="c">
                          <div class="stt-cell-wrap">
                            <input type="checkbox" ${isIncluded ? "checked" : ""}
                                   style="width:15px;height:15px;cursor:pointer;"
                                   title="Hiển thị / ẩn dòng tiêu đề hệ này trên bản in"
                                   onchange="App.toggleItemIncluded(${sIdx}, ${iIdx}, this.checked)">
                            <input type="text" style="width:44px;text-align:center;padding:3px 4px;font-weight:800;color:#1d4ed8;border-color:#93c5fd;background:#fff;"
                                   value="${esc(it.stt || "")}" placeholder="${secLetter}1"
                                   title="Ký hiệu hệ hiển thị ở cột STT trên bản in (VD: ${secLetter}1, ${secLetter}.1, ${secLetter}2...)"
                                   oninput="App.updateItemStt(${sIdx}, ${iIdx}, this.value)"
                                   onchange="App.commitItemStt(${sIdx}, ${iIdx}, this.value, false)">
                            <div class="stt-move-stack">
                              <button type="button" class="stt-move-btn" ${isFirstRow ? "disabled" : ""} onclick="App.moveItemInSection(${sIdx}, ${iIdx}, -1)" title="Di chuyển lên">▲</button>
                              <button type="button" class="stt-move-btn" ${isLastRow ? "disabled" : ""} onclick="App.moveItemInSection(${sIdx}, ${iIdx}, 1)" title="Di chuyển xuống">▼</button>
                            </div>
                          </div>
                        </td>
                        ${priceDisplayMode === "custom_groups" ? '<td class="c">—</td>' : ""}
                        <td>
                          <input type="text" style="width:100%;padding:5px;background:#fff;" value="${esc(it.name_jp || "")}" placeholder="システム (tùy chọn)"
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'name_jp', this.value)">
                        </td>
                        <td>
                          <input type="text" id="sys-hdr-name-${sIdx}-${iIdx}" style="width:100%;font-weight:800;color:#1e3a8a;border-color:#93c5fd;background:#fff;"
                                 value="${esc(it.name_vi || "")}"
                                 placeholder="VD: Hệ 1 – Tháp xử lý khí FSD 0.5 - Model 55 (35 m³/min)"
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'name_vi', this.value)">
                        </td>
                        <td colspan="${rightSpan}" style="font-size:11.5px;color:#475569;">
                          <span class="tag-group-pill">Tiêu đề Hệ Tháp</span>
                          <button type="button" class="btn btn-sm" style="padding:2px 8px;font-size:11px;margin-left:8px;"
                                  onclick="App.convertSystemHeaderToItem(${sIdx}, ${iIdx})"
                                  title="Chuyển dòng tiêu đề hệ này về lại hạng mục bình thường">↩ Về hạng mục</button>
                        </td>
                        <td class="c">
                          <button type="button" class="btn btn-sm btn-danger" onclick="App.removeItem(${sIdx}, ${iIdx})" title="Xóa tiêu đề hệ này">${iconSvg("trash")}</button>
                        </td>
                      </tr>
                    `;
                      }
                      const belowCost =
                        isIncluded &&
                        showCost &&
                        it.cost_price &&
                        it.unit_price < it.cost_price;
                      const itemKey = `${sIdx}:${iIdx}`;
                      const isCheckedForGroup = (
                        state.selectedGroupItemKeys || []
                      ).includes(itemKey);
                      const compBreakdown =
                        it.item_type === "tower_bundle"
                          ? hydrateTowerBundleBreakdown(it, q, sec)
                          : null;
                      const isPricedSysHdr = isPricedSystemHeader(it);
                      return `
                      <tr class="${isIncluded ? "" : "row-excluded"} ${isPricedSysHdr ? "priced-system-header-row" : ""}">
                        <td class="c">
                          <div class="stt-cell-wrap">
                            <input type="checkbox" ${isIncluded ? "checked" : ""}
                                   style="width:15px;height:15px;cursor:pointer;"
                                   title="${isIncluded ? "Đang tính vào báo giá (Bỏ tích để KHÔNG báo giá mục này)" : "Đang ẩn / KHÔNG báo giá (Tích để tính lại)"}"
                                   onchange="App.toggleItemIncluded(${sIdx}, ${iIdx}, this.checked)">
                            <input type="text" style="width:44px;text-align:center;padding:3px 4px;${isPricedSysHdr ? "border-color:#93c5fd;background:#fff;font-weight:800;color:#1d4ed8;" : it.stt_custom ? "border-color:#60a5fa;background:#eff6ff;font-weight:700;color:#1d4ed8;" : ""}"
                                   value="${esc(it.stt)}"
                                   title="Nhập số (1, 2...) hoặc nhập mã hệ (${secLetter}1, ${secLetter}.1...) rồi Enter để đặt làm Tiêu đề Hệ (vẫn giữ nguyên giá cả)"
                                   oninput="App.updateItemStt(${sIdx}, ${iIdx}, this.value)"
                                   onchange="if(this.dataset.enterHandled==='1'){this.dataset.enterHandled='';return;} App.commitItemStt(${sIdx}, ${iIdx}, this.value, false)"
                                   onkeydown="if(event.key==='Enter'){event.preventDefault();this.dataset.enterHandled='1';App.commitItemStt(${sIdx}, ${iIdx}, this.value, true);}">
                            <div class="stt-move-stack">
                              <button type="button" class="stt-move-btn" ${isFirstRow ? "disabled" : ""} onclick="App.moveItemInSection(${sIdx}, ${iIdx}, -1)" title="Di chuyển lên">▲</button>
                              <button type="button" class="stt-move-btn" ${isLastRow ? "disabled" : ""} onclick="App.moveItemInSection(${sIdx}, ${iIdx}, 1)" title="Di chuyển xuống">▼</button>
                            </div>
                          </div>
                          ${isPricedSysHdr ? '<div style="margin-top:2px;"><span class="tag-group-pill" style="font-size:9.5px;padding:1px 5px;">Tiêu đề Hệ</span></div>' : ""}
                          ${!isIncluded ? '<div style="margin-top:2px;"><span class="tag-excluded" style="font-size:9.5px;">Không BG</span></div>' : ""}
                        </td>
                        ${
                          priceDisplayMode === "custom_groups"
                            ? `
                          <td class="c">
                            <input type="checkbox" ${isCheckedForGroup ? "checked" : ""} ${!isIncluded ? "disabled" : ""}
                                   style="width:15px;height:15px;cursor:pointer;"
                                   onchange="App.toggleGroupSelectItem('${itemKey}', this.checked)">
                          </td>
                        `
                            : ""
                        }
                        <td>
                          <input type="text" style="width:100%;padding:5px" value="${esc(it.name_jp || "")}" placeholder="洗浄塔 / 排気ファン"
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'name_jp', this.value)">
                        </td>
                        <td>
                          <input type="text" class="excl-strike" style="width:100%;font-weight:700;margin-bottom:4px;" value="${esc(it.name_vi || "")}"
                                 placeholder="Tên thiết bị / dịch vụ..."
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'name_vi', this.value)">
                          <input type="text" style="width:100%;font-size:12px;color:#374151;" value="${esc(it.specs_text || "")}"
                                 placeholder="Thông số (VD: 2,100 CMH  750 Pa  1.5 Kw, 3phase, 380V...)"
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'specs_text', this.value)">
                          ${
                            specDetailLevel === "basic" &&
                            it.specs_text &&
                            formatSpecForLevel(it.specs_text, "basic") !==
                              it.specs_text.trim()
                              ? `
                            <div style="font-size:11px;color:#0369a1;margin-top:2px;">
                              Rút gọn: <strong>${esc(formatSpecForLevel(it.specs_text, "basic"))}</strong>
                            </div>
                          `
                              : ""
                          }

                          ${
                            priceDisplayMode === "custom_groups"
                              ? `
                            <div style="display:flex;align-items:center;gap:6px;margin-top:4px;">
                              <span style="font-size:11px;font-weight:700;color:#1d4ed8;">Nhóm gộp giá:</span>
                              <input type="text" style="flex:1;max-width:240px;padding:2px 6px;font-size:11.5px;border-color:#93c5fd;background:#eff6ff;"
                                     value="${esc(it.merge_group || "")}"
                                     placeholder="Để trống = báo giá tách riêng"
                                     oninput="App.updateItemField(${sIdx}, ${iIdx}, 'merge_group', this.value)">
                              ${it.merge_group ? `<button type="button" class="btn btn-sm" style="padding:1px 6px;font-size:10.5px;" onclick="App.clearItemMergeGroup(${sIdx}, ${iIdx})">Tách</button>` : ""}
                            </div>
                          `
                              : ""
                          }

                          ${
                            compBreakdown
                              ? `
                            <div class="comp-toggle-strip">
                              <strong style="color:var(--navy);">Cấu phần gói (bỏ tích để trừ giá):</strong>
                              ${["tower", "fan", "pump", "panel", "stage"]
                                .map((ck) => {
                                  const cObj = compBreakdown[ck];
                                  if (!cObj) return "";
                                  const cOn = cObj.included !== false;
                                  return `
                                  <label class="comp-toggle-chip ${cOn ? "" : "is-off"}" title="${esc(cObj.label)}: ${fmtVnd(cObj.base)} đ">
                                    <input type="checkbox" ${cOn ? "checked" : ""}
                                           onchange="App.toggleBundleComponent(${sIdx}, ${iIdx}, '${ck}', this.checked)">
                                    ${esc(cObj.shortLabel || ck)}
                                  </label>
                                `;
                                })
                                .join("")}
                            </div>
                          `
                              : ""
                          }

                          <div style="margin-top:6px;">
                            <div class="row-between" style="margin-bottom:4px;">
                              <button class="btn btn-sm" style="padding:2px 8px;font-size:11px;" onclick="App.addSubLine(${sIdx}, ${iIdx})">
                                + Thêm mô tả
                              </button>
                            </div>
                            ${(it.sub_lines || [])
                              .map(
                                (sl, slIdx) => `
                              <div class="subline-row">
                                <input type="text" style="flex:1;min-width:140px;padding:3px 6px;font-size:12px;background:#f8fafc"
                                       value="${esc(sl.text)}" placeholder="Nội dung dòng con (VD: + pH計Đo pH)"
                                       oninput="App.updateSubLine(${sIdx}, ${iIdx}, ${slIdx}, 'text', this.value)">
                                <input type="text" style="width:72px;padding:3px 6px;font-size:12px;background:#f8fafc"
                                       value="${esc(sl.right_text || "")}" placeholder="x 1 set"
                                       oninput="App.updateSubLine(${sIdx}, ${iIdx}, ${slIdx}, 'right_text', this.value)">
                                <input type="text" style="width:110px;padding:3px 6px;font-size:12px;background:#f8fafc"
                                       value="${esc(sl.remark || "")}" placeholder="Ghi chú"
                                       oninput="App.updateSubLine(${sIdx}, ${iIdx}, ${slIdx}, 'remark', this.value)">
                                <button class="btn btn-sm btn-danger" style="padding:2px 6px;font-size:11px;"
                                        title="${sl.component_key ? "Xóa dòng này sẽ trừ luôn giá cấu phần tương ứng khỏi gói" : "Xóa dòng mô tả con"}"
                                        onclick="App.removeSubLine(${sIdx}, ${iIdx}, ${slIdx})">×</button>
                              </div>
                            `,
                              )
                              .join("")}
                          </div>
                        </td>
                        <td class="c">
                          <input type="text" style="width:70px;text-align:center;padding:5px" value="${esc(it.unit || "Pc/Cái")}"
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'unit', this.value)">
                        </td>
                        <td class="r">
                          <input type="number" id="input-qty-${sIdx}-${iIdx}" class="num" style="width:54px;padding:5px" min="1" value="${it.quantity || 1}"
                                 onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                                 oninput="App.updateItemPriceCalc(${sIdx}, ${iIdx}, 'quantity', this.value, this)"
                                 onblur="App.handleItemPriceBlur(${sIdx}, ${iIdx}, 'quantity', this)">
                        </td>
                        ${
                          showCost
                            ? `
                          <td class="r cost-col">
                            <input type="number" id="input-cost-${sIdx}-${iIdx}" class="num" style="width:110px;padding:5px;background:#fffbeb" min="0" value="${it.cost_price || 0}"
                                   onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                                   oninput="App.updateItemPriceCalc(${sIdx}, ${iIdx}, 'cost_price', this.value, this)"
                                   onblur="App.handleItemPriceBlur(${sIdx}, ${iIdx}, 'cost_price', this)">
                          </td>
                        `
                            : ""
                        }
                        <td class="r">
                          <input type="number" id="input-base-${sIdx}-${iIdx}" class="num" style="width:116px;padding:5px" min="0" value="${it.base_price || 0}"
                                 onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                                 oninput="App.updateItemPriceCalc(${sIdx}, ${iIdx}, 'base_price', this.value, this)"
                                 onblur="App.handleItemPriceBlur(${sIdx}, ${iIdx}, 'base_price', this)">
                        </td>
                        <td class="r">
                          <div style="display:flex;align-items:center;justify-content:flex-end;gap:3px;">
                            <span style="font-size:12px;color:var(--muted);font-weight:700;">×</span>
                            <input type="number" id="input-adj-${sIdx}-${iIdx}" class="num" min="0" step="0.01"
                                   style="width:90px;padding:5px;color:${Number(it.adjustment ?? 1) < 1 ? "var(--red)" : Number(it.adjustment ?? 1) > 1 ? "var(--green)" : "inherit"};font-weight:700;"
                                   value="${it.adjustment ?? 1}"
                                   onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                                   oninput="App.updateItemPriceCalc(${sIdx}, ${iIdx}, 'adjustment', this.value, this)"
                                   onblur="App.handleItemPriceBlur(${sIdx}, ${iIdx}, 'adjustment', this)">
                          </div>
                          <div id="adj-diff-hint-${sIdx}-${iIdx}" style="font-size:10.5px;color:${it.unit_price - it.base_price < 0 ? "var(--red)" : it.unit_price - it.base_price > 0 ? "var(--green)" : "var(--muted)"};margin-top:2px;">
                            ${it.unit_price - it.base_price === 0 ? "Giá gốc (×1)" : `${it.unit_price - it.base_price > 0 ? "+" : ""}${fmtVnd(it.unit_price - it.base_price)} đ`}
                          </div>
                        </td>
                        <td class="r">
                          <input type="number" id="input-unit-${sIdx}-${iIdx}" class="num" style="width:120px;padding:5px;font-weight:700;background:#f0fdf4;" min="0"
                                 value="${it.unit_price || 0}"
                                 onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                                 oninput="App.updateItemPriceCalc(${sIdx}, ${iIdx}, 'unit_price', this.value, this)"
                                 onblur="App.handleItemPriceBlur(${sIdx}, ${iIdx}, 'unit_price', this)">
                          <div id="below-cost-${sIdx}-${iIdx}" style="color:var(--red);font-size:10.5px;font-weight:700;display:${belowCost ? "block" : "none"};">${iconSvg("alert")} Thấp hơn Cost!</div>
                        </td>
                        <td class="r" id="cell-total-${sIdx}-${iIdx}" style="font-weight:700;">
                          ${isIncluded ? fmtVnd(it.total_price) : '<span style="color:#94a3b8;">0</span>'}
                        </td>
                        <td>
                          <input type="text" style="width:96px;padding:5px" value="${esc(it.remark || "")}" placeholder="KYOWA JP..."
                                 oninput="App.updateItemField(${sIdx}, ${iIdx}, 'remark', this.value)">
                        </td>
                        <td class="c">
                          <button class="btn btn-sm btn-danger" onclick="App.removeItem(${sIdx}, ${iIdx})" title="Xóa hạng mục này">${iconSvg("trash")}</button>
                        </td>
                      </tr>
                    `;
                    })
                    .join("")}
                  ${
                    sec.showSubtotal
                      ? `
                    <tr class="sub-row">
                      <td colspan="${(showCost ? 9 : 8) + (priceDisplayMode === "custom_groups" ? 1 : 0)}" class="r">${esc(sec.subtotalLabel || "Cộng nhóm")}</td>
                      <td class="r" id="sec-subtotal-${sIdx}">${fmtVnd(sec.subtotal)}</td>
                      <td colspan="2"></td>
                    </tr>
                  `
                      : ""
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
          })
          .join("")}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">4. Điều Kiện Thương Mại (記 Ghi chú ① → ⑦)</h3>
            <div class="row">
              <button class="btn btn-sm" onclick="App.applyTermsPreset('taikisha')">Mẫu Hệ Tháp (30-60-10)</button>
              <button class="btn btn-sm" onclick="App.applyTermsPreset('smc')">Mẫu Thiết Bị Lẻ (Thỏa thuận)</button>
              <button class="btn btn-sm" onclick="App.applyTermsPreset('mektec')">Mẫu Bơm (BH 6T)</button>
            </div>
          </div>

          <div class="grid-2" style="gap:10px;">
            <label class="field">
              ① Thời hạn báo giá (Ngày / 日間)
              <input type="number" value="${esc(q.terms?.validity_days ?? 30)}"
                     oninput="App.updateTermField('validity_days', Number(this.value))">
            </label>
            <label class="field">
              <span>② Địa điểm giao hàng (Delivery先) <span style="color:var(--red);">*</span></span>
              <select id="deliveryPlaceTypeSelect"
                      style="${!dpState.type ? "border-color:#f59e0b;background:#fffbeb;" : ""}"
                      onchange="App.onChangeDeliveryPlaceType(this.value)">
                <option value="" ${!dpState.type ? "selected" : ""}>-- Chọn địa điểm giao hàng (Bắt buộc trước khi xuất) --</option>
                <option value="kyowa_factory" ${dpState.type === "kyowa_factory" ? "selected" : ""}>Nhà máy Kyowa (協和化工ベトナム工場渡し)</option>
                <option value="construction_site" ${dpState.type === "construction_site" ? "selected" : ""}>Tại chân công trình (工事現場で引き渡し)</option>
                <option value="other" ${dpState.type === "other" ? "selected" : ""}>Khác (Nhập tự do...)</option>
              </select>
              ${
                dpState.type === "other"
                  ? `
                <input type="text" id="deliveryPlaceCustomInput"
                       style="margin-top:5px;${!dpState.vi ? "border-color:var(--red);background:#fff5f5;" : ""}"
                       placeholder="Nhập địa điểm giao hàng cụ thể (Bắt buộc)..."
                       value="${esc(dpState.vi)}"
                       oninput="App.onInputDeliveryPlaceCustom(this.value)">
              `
                  : ""
              }
            </label>
            <label class="field">
              ③ Thời gian giao hàng (Ngày / 日間)
              <input type="number" value="${esc(q.terms?.delivery_days ?? 180)}"
                     oninput="App.updateTermField('delivery_days', Number(this.value))">
            </label>
            <label class="field">
              ④ Thời hạn bảo hành (Tháng / か月)
              <input type="number" value="${esc(q.terms?.warranty_months ?? 12)}"
                     oninput="App.updateTermField('warranty_months', Number(this.value))">
            </label>
            <label class="field" style="grid-column: 1 / -1;">
              ⑤ Ghi chú phạm vi Lắp đặt, Vận chuyển & điều kiện áp dụng (Mã 12)
              <div class="note-preset-row">
                <button type="button" class="btn btn-sm" onclick="App.applyNote5InstallPreset('none')">Chưa gồm Lắp đặt & VC</button>
                <button type="button" class="btn btn-sm" onclick="App.applyNote5InstallPreset('ship_only')">Đã gồm VC, chưa Lắp đặt</button>
                <button type="button" class="btn btn-sm" onclick="App.applyNote5InstallPreset('install_only')">Đã gồm Lắp đặt, chưa VC</button>
                <button type="button" class="btn btn-sm" onclick="App.applyNote5InstallPreset('both')">Đã gồm cả Lắp đặt & VC</button>
                <button type="button" class="btn btn-sm btn-navy" onclick="App.syncNote5FromServices()"
                        title="Tự động điền ghi chú theo trạng thái mục Vận chuyển (${svcCov.hasShip ? "Có" : "Chưa có"}) & Lắp đặt (${svcCov.hasInstall ? "Có" : "Chưa có"}) đang có trong báo giá">
                  ${iconSvg("refresh")} Tự khớp theo DV (${svcCov.hasShip ? "Có VC" : "Ko VC"} · ${svcCov.hasInstall ? "Có LĐ" : "Ko LĐ"})
                </button>
              </div>
              <textarea id="note5Textarea" rows="2" oninput="App.updateTermField('note_5_vi', this.value)">${esc(q.terms?.note_5_vi || "")}</textarea>
            </label>
            <label class="field" style="grid-column: 1 / -1;">
              ⑥ Phương pháp thanh toán (Mỗi dòng 1 đợt thanh toán)
              <textarea rows="3" oninput="App.updatePaymentLines(this.value)">${esc((q.terms?.payment_lines || []).join("\n"))}</textarea>
            </label>
            <label class="field">
              ⑦ Tên tài khoản ngân hàng
              <input type="text" value="${esc(q.terms?.bank_account_name_vi || "KYOWA KAKO VIETNAM CO.,LTD")}"
                     oninput="App.updateTermField('bank_account_name_vi', this.value)">
            </label>
            <label class="field">
              Số tài khoản & Ngân hàng
              <input type="text" value="${esc(q.terms?.bank_account_no || "3680022466")} - ${esc(q.terms?.bank_name_vi || "BIDV - CN Tân Bình")}"
                     oninput="App.updateBankCombined(this.value)">
            </label>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">5. Tổng Hợp Giá Báo, Chênh Lệch & Thuế VAT</h3>
            <div class="row" style="align-items:center;gap:6px;">
              <span style="font-weight:700;font-size:13px;">Thuế suất VAT:</span>
              <div class="row" style="gap:4px;">
                ${[0, 5, 8, 10]
                  .map(
                    (pct) => `
                  <button type="button" class="btn btn-sm ${Number(q.vat_percent) === pct ? "btn-navy" : ""}"
                          id="vatPresetBtn-${pct}"
                          style="padding:4px 8px;font-size:12px;"
                          onclick="App.setQuickVatPercent(${pct})">${pct}%</button>
                `,
                  )
                  .join("")}
              </div>
              <div style="display:flex;align-items:center;gap:4px;">
                <input type="number" id="vatPercentInput" class="num" min="0" max="100" step="0.1"
                       style="width:72px;padding:5px 7px;font-weight:700;"
                       value="${q.vat_percent ?? 8}"
                       title="Nhập mức thuế VAT tùy ý (%)"
                       onkeydown="if(event.key==='-'||event.key==='e'||event.key==='E')event.preventDefault()"
                       oninput="App.onVatPercentInput(this.value, this)">
                <span style="font-weight:700;">%</span>
              </div>
            </div>
          </div>

          <table class="data-table" id="summaryTotalsTable">
            <tbody>
              ${
                showCost
                  ? `
                <tr>
                  <td class="cost-col"><strong>Tổng Giá Cost Nội Bộ (Snapshot tại thời điểm lập)</strong></td>
                  <td class="r cost-col" id="sumCostVal"><strong>${fmtVnd(q.subtotal_cost)} VND</strong></td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td>Tổng Giá Gốc Cơ Bản (Trước điều chỉnh thương lượng)</td>
                <td class="r" id="sumBaseVal">${fmtVnd(q.subtotal_base)} VND</td>
              </tr>
              <tr>
                <td>Tổng Chênh Lệch Thương Lượng (+/-)</td>
                <td class="r" id="sumDiffVal" style="font-weight:700;color:${q.subtotal_before_tax - q.subtotal_base < 0 ? "var(--red)" : "var(--green)"}">
                  ${q.subtotal_before_tax - q.subtotal_base >= 0 ? "+" : ""}${fmtVnd(q.subtotal_before_tax - q.subtotal_base)} VND
                </td>
              </tr>
              <tr class="sub-row">
                <td>${esc(q.terms?.total_label_before_tax || "Tổng trước thuế (Total Before TAX)")}</td>
                <td class="r" id="sumPreTaxVal">${fmtVnd(q.subtotal_before_tax)} VND</td>
              </tr>
              <tr>
                <td id="sumVatLabel">Thuế GTGT (TAX VAT ${q.vat_percent}%)</td>
                <td class="r" id="sumVatVal">${fmtVnd(q.vat_amount)} VND</td>
              </tr>
              <tr class="total-row">
                <td>TỔNG CỘNG SAU THUẾ (Total - After TAX)</td>
                <td class="r" id="sumPostTaxVal">${fmtVnd(q.total_after_tax)} VND</td>
              </tr>
              ${
                showCost
                  ? `
                <tr>
                  <td class="cost-col"><strong>Lợi nhuận gộp dự kiến (Giá trước thuế − Giá Cost)</strong></td>
                  <td class="r cost-col" id="sumMarginVal">
                    <strong>+${fmtVnd(q.subtotal_before_tax - q.subtotal_cost)} VND</strong>
                    (${q.subtotal_before_tax > 0 ? Math.round(((q.subtotal_before_tax - q.subtotal_cost) / q.subtotal_before_tax) * 100) : 0}%)
                  </td>
                </tr>
              `
                  : ""
              }
            </tbody>
          </table>

          <label class="field" style="margin-top: 12px;">
            Ghi chú nội bộ (Chỉ lưu trong hệ thống, không in ra báo giá khách hàng)
            <textarea rows="2" placeholder="Ghi chú lịch sử thương lượng, chiết khấu, yêu cầu đặc biệt..."
                      oninput="App.updateQField('internal_notes', this.value)">${esc(q.internal_notes || "")}</textarea>
          </label>
        </div>
      </div>
      </fieldset>

      <div class="card" style="padding:12px 16px;">
        <div class="row" style="justify-content: flex-end; gap:8px;">
          ${
            canEdit
              ? `
            <button class="btn btn-primary" onclick="App.saveActiveQuotation()">
              ${iconSvg("save")} ${isDirectorEmerg ? "Lưu (Kèm lý do)" : "Lưu"}
            </button>
            ${
              !isBasic &&
              !canApprove &&
              (q.status === "draft" || q.status === "rejected" || !q.id)
                ? `
              <button class="btn" style="background:#f59e0b;color:#fff;border-color:#d97706;" onclick="App.saveAndSubmitForApproval()">
                ${iconSvg("send")} Lưu & Gửi Duyệt
              </button>
            `
                : ""
            }
            ${
              !isBasic &&
              canApprove &&
              isCurrentPic &&
              !isDirectorEmerg &&
              (q.status === "draft" || q.status === "rejected" || !q.id)
                ? `
              <button class="btn btn-primary" style="background:#0284c7;border-color:#0284c7;" onclick="App.saveAndSelfApproveQuotation()">
                ${iconSvg("checkCircle")} Lưu & Tự Phê Duyệt
              </button>
            `
                : ""
            }
            ${
              isDirectorEmerg
                ? `
              <button class="btn btn-primary" style="background:#4f46e5;border-color:#4338ca;" onclick="App.directorSaveAndApproveQuotation()">
                ${iconSvg("checkCircle")} Giám đốc chỉnh sửa và duyệt
              </button>
            `
                : ""
            }
          `
              : canDirTakeover
                ? `
            <button class="btn btn-primary" style="background:#4f46e5;border-color:#4338ca;" onclick="App.startDirectorTakeoverEdit()">
              ${iconSvg("edit")} Chuyển PIC sang tôi &amp; Bắt đầu sửa
            </button>
          `
                : ""
          }
          ${
            canTransferPic
              ? `
            <button class="btn" style="background:#e0f2fe;color:#0369a1;border-color:#7dd3fc;font-weight:700;" onclick="App.openTransferPicModal(${q.id})">
              ⇄ Chuyển PIC
            </button>
          `
              : ""
          }
          ${
            canWithdraw
              ? `
            <button class="btn" style="background:#f59e0b;color:#fff;border-color:#d97706;" onclick="App.withdrawQuoteFromApproval(${q.id})">
              ↺ Rút về Đang soạn
            </button>
          `
              : ""
          }
          ${
            canSendBasic
              ? `
            <button class="btn" style="background:#0891b2;color:#fff;border-color:#0e7490;" onclick="App.sendBasicQuote(this)">
              ${iconSvg("send")} Gửi báo giá
            </button>
          `
              : ""
          }
          ${
            !isBasic &&
            q.id &&
            !isDeleted &&
            canApprove &&
            q.status === "pending_approval"
              ? `
            <button class="btn btn-primary" style="background:#0284c7;border-color:#0284c7;" onclick="App.changeQuoteStatus(${q.id}, 'approved')">
              ${iconSvg("checkCircle")} Phê Duyệt Báo Giá
            </button>
            <button class="btn btn-danger" onclick="App.changeQuoteStatus(${q.id}, 'rejected')">
              ${iconSvg("x")} Yêu Cầu Sửa
            </button>
          `
              : ""
          }
          ${
            canMarkSentOfficial
              ? `
            <button class="btn" style="background:#2563eb;color:#fff;border-color:#1d4ed8;" onclick="App.openMarkSentModal(${q.id})">
              ${iconSvg("mail")} Đánh dấu Đã gửi KH
            </button>
          `
              : ""
          }
          ${
            canCancel
              ? `
            <button class="btn btn-danger" onclick="App.openCancelQuoteModal(${q.id})">
              ${iconSvg("x")} Hủy báo giá
            </button>
          `
              : ""
          }
          <button class="btn btn-navy" onclick="App.showTab('print')">
            ${iconSvg("printer")} ${expState.allowed ? "In / PDF →" : "Xem Bản In →"}
          </button>
        </div>
      </div>
    `;
    renderRemoteUpdateBanner();
  }

  function onChangeQuoteFlowType(val) {
    if (!state.activeQuote) return;
    const isBasic = val === "basic";
    state.activeQuote.flow_type = isBasic ? "basic" : "detailed";
    if (isBasic) {
      const ppl = resolveQuotePeople(state.activeQuote);
      state.activeQuote.signer_name =
        ppl.creatorName && ppl.creatorName !== "—"
          ? ppl.creatorName
          : state.currentUser?.full_name || "Nhân viên Kinh doanh";
    } else {
      state.activeQuote.signer_name = "NGUYỄN BẢO TRƯỜNG";
    }
    state.activeQuoteDirty = true;
    renderFlow2();
    renderPrintView();
  }

  function updateQField(field, value) {
    if (!state.activeQuote) return;
    state.activeQuote[field] = value;
    updateActiveQuoteBadge();
  }

  function onSelectApproverUser(val) {
    const q = state.activeQuote;
    if (!q) return;

    const customInput = document.getElementById("approverNameCustomInput");
    const phoneInput = document.getElementById("approverPhoneInput");

    if (val === "__custom__") {
      q._customApprover = true;
      if (customInput) {
        customInput.style.display = "block";
        customInput.focus();
      }
      return;
    }

    const user = (state.users || []).find((u) => String(u.id) === String(val));
    if (!user) return;

    q._customApprover = false;
    q.approver_name = user.full_name || "";
    q.approver_phone = user.phone || "";

    if (customInput) {
      customInput.value = q.approver_name;
      customInput.style.display = "none";
    }
    if (phoneInput) {
      phoneInput.value = q.approver_phone;
    }
    toast(
      `Đã chọn Người duyệt: ${q.approver_name}${q.approver_phone ? ` (SĐT: ${q.approver_phone})` : ""}`,
    );
  }

  function onSelectPicUser(val) {
    const q = state.activeQuote;
    if (!q) return;
    if (q.id) {
      toast(
        'Vui lòng dùng nút "⇄ Chuyển PIC" để đổi người phụ trách cho báo giá đã lưu.',
      );
      return;
    }

    const phoneInput = document.getElementById("picPhoneInput");
    const user = (state.users || []).find((u) => String(u.id) === String(val));
    if (!user) return;

    q._customPic = false;
    q.pic_username = user.username || "";
    q.pic_name = user.full_name || "";
    q.pic_phone = user.phone || "";

    if (phoneInput) {
      phoneInput.value = q.pic_phone;
    }
    toast(
      `Đã chọn Người đảm trách (PIC): ${q.pic_name}${q.pic_phone ? ` (SĐT: ${q.pic_phone})` : ""}`,
    );
  }

  function updateTermField(field, value) {
    if (!state.activeQuote) return;
    state.activeQuote.terms = state.activeQuote.terms || {};
    state.activeQuote.terms[field] = value;
  }

  function updatePaymentLines(text) {
    if (!state.activeQuote) return;
    state.activeQuote.terms = state.activeQuote.terms || {};
    state.activeQuote.terms.payment_lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  function updateBankCombined(val) {
    if (!state.activeQuote) return;
    const parts = val.split("-");
    state.activeQuote.terms.bank_account_no = (parts[0] || "").trim();
    state.activeQuote.terms.bank_name_vi = parts.slice(1).join("-").trim();
  }

  function onChangeDeliveryPlaceType(val) {
    if (!state.activeQuote) return;
    state.activeQuote.terms = state.activeQuote.terms || {};
    const type = String(val || "").trim();
    state.activeQuote.terms.delivery_place_type = type;
    if (type === "kyowa_factory") {
      state.activeQuote.terms.delivery_place_vi =
        DELIVERY_PLACE_PRESETS.kyowa_factory.vi;
      state.activeQuote.terms.delivery_place_jp =
        DELIVERY_PLACE_PRESETS.kyowa_factory.jp;
    } else if (type === "construction_site") {
      state.activeQuote.terms.delivery_place_vi =
        DELIVERY_PLACE_PRESETS.construction_site.vi;
      state.activeQuote.terms.delivery_place_jp =
        DELIVERY_PLACE_PRESETS.construction_site.jp;
    } else if (type === "other") {
      // Nếu đang là giá trị mặc định của 2 option chuẩn thì xóa sạch để người dùng nhập mới
      const curVi = String(
        state.activeQuote.terms.delivery_place_vi || "",
      ).trim();
      if (
        curVi === DELIVERY_PLACE_PRESETS.kyowa_factory.vi ||
        curVi === DELIVERY_PLACE_PRESETS.construction_site.vi
      ) {
        state.activeQuote.terms.delivery_place_vi = "";
      }
      state.activeQuote.terms.delivery_place_jp =
        state.activeQuote.terms.delivery_place_vi || "";
    } else {
      state.activeQuote.terms.delivery_place_vi = "";
      state.activeQuote.terms.delivery_place_jp = "";
    }
    renderFlow2();
    if (type === "other") {
      setTimeout(
        () => document.getElementById("deliveryPlaceCustomInput")?.focus(),
        20,
      );
    }
  }

  function onInputDeliveryPlaceCustom(val) {
    if (!state.activeQuote) return;
    state.activeQuote.terms = state.activeQuote.terms || {};
    state.activeQuote.terms.delivery_place_type = "other";
    state.activeQuote.terms.delivery_place_vi = val;
    state.activeQuote.terms.delivery_place_jp = val;
    const inp = document.getElementById("deliveryPlaceCustomInput");
    if (inp) {
      const empty = !String(val || "").trim();
      inp.style.borderColor = empty ? "var(--red)" : "";
      inp.style.background = empty ? "#fff5f5" : "";
    }
  }

  function applyTermsPreset(preset) {
    if (!state.activeQuote) return;
    const t = state.activeQuote.terms || {};
    if (preset === "taikisha") {
      Object.assign(t, {
        validity_days: 30,
        delivery_place_type: "construction_site",
        delivery_place_vi: DELIVERY_PLACE_PRESETS.construction_site.vi,
        delivery_place_jp: DELIVERY_PLACE_PRESETS.construction_site.jp,
        delivery_days: 180,
        warranty_months: 12,
        note_5_vi:
          "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ.\nBG trên chưa bao gồm phí nâng hạ tại công trình và cẩu đưa vào vị trí lắp đặt.",
        note_5_highlight: false,
        payment_lines: [
          "- Thanh toán lần 1 1回目 : Cọc 30% 契約時に30％前金",
          "- Thanh toán lần 2 2回目 : 60% sau khi giao hàng 納品後に60％",
          "- Thanh toán lần 3 3回目 : 10% sau khi lắp đặt 設置後に残り10％",
        ],
        total_label_before_tax: "Total (A) + (B) - Before TAX",
      });
      state.activeQuote.vat_percent = 8;
    } else if (preset === "smc") {
      Object.assign(t, {
        validity_days: 30,
        delivery_place_type: "construction_site",
        delivery_place_vi: DELIVERY_PLACE_PRESETS.construction_site.vi,
        delivery_place_jp: DELIVERY_PLACE_PRESETS.construction_site.jp,
        delivery_days: 180,
        warranty_months: 12,
        note_5_vi:
          "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ.",
        note_5_highlight: false,
        payment_lines: [
          "Phương pháp thanh toán: Theo thỏa thuận",
          "支払方法：打ち合わせによる",
        ],
        total_label_before_tax: "TOTAL",
      });
      state.activeQuote.vat_percent = 0;
    } else if (preset === "mektec") {
      Object.assign(t, {
        validity_days: 30,
        delivery_place_type: "other",
        delivery_place_vi: "KCN Thăng Long II, Hưng Yên, Hà Nội",
        delivery_place_jp: "KCN Thăng Long II, Hưng Yên, Hà Nội",
        delivery_days: 120,
        warranty_months: 6,
        note_5_vi:
          "Báo giá trên chỉ áp dụng khi lấy toàn bộ sản phẩm. TH lấy lẻ báo giá sẽ thay đổi.",
        note_5_highlight: true,
        payment_lines: [
          "支払方法：打ち合わせによる",
          "Phương pháp thanh toán: Theo thỏa thuận",
        ],
        total_label_before_tax: "TOTAL before TAX",
      });
      state.activeQuote.vat_percent = 0;
    }
    renderFlow2();
    toast("Đã áp dụng mẫu điều kiện thương mại!");
  }

  function toggleAutoCalcMgmt(checked) {
    const q = state.activeQuote;
    if (!q) return;
    q.terms = q.terms || {};
    q.terms.auto_calc_mgmt = Boolean(checked);
    recalcActiveQuoteTotals();
    renderFlow2();
    toast(
      checked
        ? "Đã bật tự động tính lại Phí QL & Thiết kế theo tổng thiết bị."
        : "Đã tắt tự động tính Phí QL & Thiết kế (cho phép nhập tay).",
    );
  }

  function setQuickAddTargetSection(idx) {
    const q = state.activeQuote;
    if (!q || !q.sections || q.sections.length === 0) return;
    const safeIdx = Math.min(
      Math.max(0, Number(idx || 0)),
      q.sections.length - 1,
    );
    state.quickAddTargetSecIdx = safeIdx;
    renderFlow2();
  }

  function setQuickTowerProdLine(pl) {
    state.quickTowerProdLine = pl;
    const list = state.models.filter((m) => m.product_line === pl);
    if (list.length > 0) {
      state.quickTowerModelCode = String(list[0].model_code);
    }
    renderFlow2();
  }

  function setQuickTowerModelCode(code) {
    state.quickTowerModelCode = String(code);
    renderFlow2();
  }

  function setQuickTowerInsertMode(mode) {
    state.quickTowerInsertMode =
      mode === "tower_bundle" ? "tower_bundle" : "itemized";
  }

  function getSelectedQuickTowerModel() {
    const list = state.models.filter(
      (m) => m.product_line === state.quickTowerProdLine,
    );
    return (
      list.find(
        (m) => String(m.model_code) === String(state.quickTowerModelCode),
      ) ||
      list[0] ||
      state.models[0]
    );
  }

  function makeSystemHeaderObject(codeLabel, titleVi, titleJp = "") {
    return {
      id: "syshdr-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      stt: codeLabel,
      stt_custom: true,
      item_type: "system_header",
      included: true,
      merge_group: "",
      name_jp: titleJp,
      name_vi: titleVi,
      specs_text: "",
      unit: "",
      quantity: 0,
      cost_price: 0,
      base_price: 0,
      adjustment: 1,
      unit_price: 0,
      total_price: 0,
      remark: "",
      sub_lines: [],
    };
  }

  function insertTowerIntoSection(secIdx) {
    const q = state.activeQuote;
    const m = getSelectedQuickTowerModel();
    if (!q || !m) return;
    if (!q.sections || q.sections.length === 0) {
      q.sections = [
        {
          id: "sec-1",
          code: "A.",
          title: "A./ Khu vực A",
          showSubtotal: true,
          subtotalLabel: "TOTAL (A)",
          items: [],
        },
      ];
    }
    const safeIdx = Math.min(
      Math.max(0, Number(secIdx || 0)),
      q.sections.length - 1,
    );
    const sec = q.sections[safeIdx];
    const secLetter = getSectionLetterPrefix(sec, safeIdx);
    const newItems = buildItemsForTowerModel(
      m,
      state.quickTowerInsertMode || "itemized",
      {},
      {},
      `s${safeIdx}-${Date.now()}`,
    );
    sec.items = sec.items || [];

    const existingRealItems = sec.items.filter((x) => !isSystemHeaderItem(x));
    const existingHeaders = sec.items.filter((x) => isAnySystemHeader(x));

    // Nếu nhóm đã có sẵn thiết bị của hệ trước đó -> tự động tách bằng Tiêu đề hệ riêng theo chữ cái nhóm (A1/A2, B1/B2, C1/C2...)
    if (existingRealItems.length > 0 && existingHeaders.length === 0) {
      const prevModelText = sec.model_ref?.product_line
        ? `${sec.model_ref.product_line} - Model ${sec.model_ref.model_code}`
        : q.selected_product_line
          ? `${q.selected_product_line} - Model ${q.selected_model_code}`
          : "Hệ tháp xử lý khí 1";
      sec.items.unshift(
        makeSystemHeaderObject(`${secLetter}1`, `Hệ 1 – ${prevModelText}`),
      );
    }

    const nextSysNum = sec.items.filter((x) => isAnySystemHeader(x)).length + 1;
    if (existingRealItems.length > 0 || existingHeaders.length > 0) {
      const nextCode = getNextSystemHeaderCode(sec, safeIdx);
      sec.items.push(
        makeSystemHeaderObject(
          nextCode,
          `Hệ ${nextSysNum} – ${m.product_line} - Model ${m.model_code} (${m.flow_rate} m³/min)`,
        ),
      );
    }

    sec.model_ref = {
      product_line: m.product_line,
      model_code: String(m.model_code),
    };
    sec.excluded_default_insts = sec.excluded_default_insts || {};
    newItems.forEach((ni) => {
      sec.items.push(ni);
    });
    renumberSectionItems(sec, false, safeIdx);
    state.quickAddTargetSecIdx = safeIdx;
    recalcActiveQuoteTotals();
    renderFlow2();
    toast(
      `Đã nạp Hệ tháp ${m.product_line} - Model ${m.model_code} vào "${sec.title || `Khu vực ${secLetter}`}" kèm tiêu đề phân hệ riêng!`,
    );
  }

  function addNewAreaWithTower() {
    const q = state.activeQuote;
    const m = getSelectedQuickTowerModel();
    if (!q || !m) return;
    q.sections = q.sections || [];

    // Mã 27: Chèn hệ tháp mới TRƯỚC nhóm "Khác" (chi phí chung) để các hệ tháp luôn liền nhau A, B, C... và "Khác" luôn ở cuối
    const firstOtherIdx = q.sections.findIndex((s) => isOtherGeneralSection(s));
    const insertAt = firstOtherIdx >= 0 ? firstOtherIdx : q.sections.length;
    const letter = indexToAlpha(insertAt);
    const areaTitle = `${letter}./ Khu vực ${letter} – Hệ tháp ${m.product_line} Model ${m.model_code}`;
    const newItems = buildItemsForTowerModel(
      m,
      state.quickTowerInsertMode || "itemized",
      {},
      {},
      `area${letter}-${Date.now()}`,
    );

    const newSec = {
      id: "sec-" + Date.now(),
      code: `${letter}.`,
      title: areaTitle,
      showSubtotal: true,
      subtotalLabel: `TOTAL (${letter})`,
      bundleMode:
        state.quickTowerInsertMode === "tower_bundle"
          ? "bundled_set"
          : "itemized",
      model_ref: {
        product_line: m.product_line,
        model_code: String(m.model_code),
      },
      excluded_default_insts: {},
      items: newItems,
    };

    q.sections.splice(insertAt, 0, newSec);
    state.quickAddTargetSecIdx = insertAt;
    normalizeSectionsOrder(q);
    renumberAllSections(q);
    recalcActiveQuoteTotals();
    renderFlow2();
    toast(
      `Đã tạo "${newSec.title}" (nhóm Khác tự động giữ ở cuối cùng) & cập nhật Phí QL/TK!`,
    );
  }

  function setQuotePriceDisplayMode(mode) {
    const q = state.activeQuote;
    if (!q) return;
    q.terms = q.terms || {};
    q.terms.price_display_mode = mode;
    if (mode !== "custom_groups") {
      state.selectedGroupItemKeys = [];
    }
    if (state.activeTab === "print") {
      renderPrintView();
    } else {
      renderFlow2();
    }
    const modeNames = {
      itemized: "Chi tiết từng thiết bị",
      per_section: "1 giá từng hệ / khu vực",
      single_total: "1 giá tổng toàn bộ",
      custom_groups: "Gộp nhóm linh hoạt",
    };
    toast(
      `Chế độ hiển thị giá: ${modeNames[mode] || mode} (Tổng báo giá không thay đổi).`,
    );
  }

  function setQuoteSpecDetailLevel(level) {
    const q = state.activeQuote;
    if (!q) return;
    q.terms = q.terms || {};
    q.terms.spec_detail_level = level === "basic" ? "basic" : "detailed";
    if (state.activeTab === "print") {
      renderPrintView();
    } else {
      renderFlow2();
    }
    toast(
      level === "basic"
        ? "Thông số gửi khách: Bản cơ bản gọn (ẩn kW, pha, V, Hz, 4P, IE3; vẫn lưu đủ dữ liệu gốc)."
        : "Thông số gửi khách: Bản chi tiết đầy đủ.",
    );
  }

  function setCustomGroupNameInput(val) {
    state.customGroupNameInput = val;
  }

  function toggleGroupSelectItem(itemKey, checked) {
    const cur = new Set(state.selectedGroupItemKeys || []);
    if (checked) cur.add(itemKey);
    else cur.delete(itemKey);
    state.selectedGroupItemKeys = Array.from(cur);
    const cntEl = document.getElementById("groupSelCount");
    if (cntEl) cntEl.textContent = state.selectedGroupItemKeys.length;
  }

  function mergeSelectedItemsIntoGroup() {
    const q = state.activeQuote;
    if (!q) return;
    const keys = state.selectedGroupItemKeys || [];
    if (keys.length < 2) {
      toast(
        'Vui lòng tích chọn ít nhất 2 hạng mục ở cột "Gộp" để gộp thành 1 nhóm giá!',
      );
      return;
    }
    const inp = document.getElementById("customGroupNameInput");
    let groupName = (inp ? inp.value : state.customGroupNameInput || "").trim();
    if (!groupName) {
      const existingCount = new Set(
        (q.sections || []).flatMap((s) =>
          (s.items || [])
            .map((x) => String(x.merge_group || "").trim())
            .filter(Boolean),
        ),
      ).size;
      groupName = `Nhóm gộp thiết bị ${existingCount + 1}`;
    }
    let count = 0;
    keys.forEach((k) => {
      const [sIdx, iIdx] = k.split(":").map(Number);
      const it = q.sections?.[sIdx]?.items?.[iIdx];
      if (it && it.included !== false) {
        it.merge_group = groupName;
        count++;
      }
    });
    state.selectedGroupItemKeys = [];
    state.customGroupNameInput = "";
    renderFlow2();
    toast(
      `Đã gộp ${count} hạng mục vào nhóm "${groupName}" (hiển thị 1 giá chung khi in/xuất)!`,
    );
  }

  function ungroupSelectedItems() {
    const q = state.activeQuote;
    if (!q) return;
    const keys = state.selectedGroupItemKeys || [];
    if (keys.length === 0) {
      toast("Vui lòng tích chọn ít nhất 1 hạng mục để tách khỏi nhóm gộp.");
      return;
    }
    keys.forEach((k) => {
      const [sIdx, iIdx] = k.split(":").map(Number);
      const it = q.sections?.[sIdx]?.items?.[iIdx];
      if (it) it.merge_group = "";
    });
    state.selectedGroupItemKeys = [];
    renderFlow2();
    toast("Đã tách các hạng mục đã chọn về hiển thị giá riêng lẻ.");
  }

  function clearItemMergeGroup(sIdx, iIdx) {
    const it = state.activeQuote?.sections?.[sIdx]?.items?.[iIdx];
    if (!it) return;
    it.merge_group = "";
    renderFlow2();
  }

  function toggleItemIncluded(sIdx, iIdx, checked) {
    const q = state.activeQuote;
    const sec = q?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it) return;
    it.included = Boolean(checked);
    renumberSectionItems(sec);
    recalcActiveQuoteTotals();
    renderFlow2();
    toast(
      checked
        ? `Đã đưa "${it.name_vi || "hạng mục"}" vào báo giá & cập nhật lại STT, tổng giá.`
        : `Đã bỏ "${it.name_vi || "hạng mục"}" khỏi báo giá (giữ lại dòng để đối chiếu, tự động cập nhật STT & tính lại phí/VAT).`,
    );
  }

  function toggleBundleComponent(sIdx, iIdx, compKey, checked) {
    const q = state.activeQuote;
    const sec = q?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it) return;
    const bd = hydrateTowerBundleBreakdown(it, q, sec);
    if (!bd || !bd[compKey]) return;

    bd[compKey].included = Boolean(checked);
    recomputeTowerBundleFromBreakdown(it);

    // Đồng bộ lại sub_lines tương ứng khi bật/tắt cấu phần trong gói (Mã 04)
    const refProd =
      it.model_ref?.product_line ||
      sec?.model_ref?.product_line ||
      q?.selected_product_line;
    const refCode =
      it.model_ref?.model_code ||
      sec?.model_ref?.model_code ||
      q?.selected_model_code;
    const m = (state.models || []).find(
      (x) =>
        x.product_line === refProd && String(x.model_code) === String(refCode),
    );
    if (m) {
      const exclMap = {};
      Object.keys(bd).forEach((k) => {
        exclMap[k] = bd[k].included === false;
      });
      // Giữ lại các dòng con tùy chỉnh người dùng tự thêm (không có component_key và không phải is_header)
      const customLines = (it.sub_lines || []).filter(
        (sl) => !sl.component_key && !sl.is_header && !sl.is_default_inst,
      );
      it.sub_lines = [
        ...buildTowerSubLinesFromModel(
          m,
          exclMap,
          sec?.excluded_default_insts || {},
        ),
        ...customLines,
      ];
    } else if (!checked) {
      it.sub_lines = (it.sub_lines || []).filter(
        (sl) => sl.component_key !== compKey,
      );
    }

    recalcActiveQuoteTotals();
    renderFlow2();
    toast(
      `${checked ? "Đã chọn lại" : "Đã bỏ"} "${bd[compKey].shortLabel}" (${checked ? "+" : "-"}${fmtVnd(bd[compKey].base)} đ) — đã tự động tính lại giá, phí QL/TK & VAT!`,
    );
  }

  function applyNote5InstallPreset(preset) {
    const q = state.activeQuote;
    if (!q) return;
    q.terms = q.terms || {};
    if (preset === "none") {
      q.terms.note_5_vi =
        "Giá trên chưa bao gồm chi phí lắp đặt và vận chuyển.";
    } else if (preset === "ship_only") {
      q.terms.note_5_vi =
        "Giá trên đã bao gồm chi phí vận chuyển, chưa bao gồm chi phí lắp đặt tại công trình.";
    } else if (preset === "install_only") {
      q.terms.note_5_vi =
        "Giá trên đã bao gồm chi phí lắp đặt tại công trình, chưa bao gồm chi phí vận chuyển.";
    } else if (preset === "both") {
      q.terms.note_5_vi =
        "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ.\nBG trên chưa bao gồm phí nâng hạ tại công trình và cẩu đưa vào vị trí lắp đặt.";
    }
    const ta = document.getElementById("note5Textarea");
    if (ta) ta.value = q.terms.note_5_vi;
    toast("Đã cập nhật Ghi chú ⑤ về Lắp đặt & Vận chuyển!");
  }

  function syncNote5FromServices() {
    const q = state.activeQuote;
    if (!q) return;
    const { hasShip, hasInstall } = detectServiceCoverage(q);
    if (!hasShip && !hasInstall) applyNote5InstallPreset("none");
    else if (hasShip && !hasInstall) applyNote5InstallPreset("ship_only");
    else if (!hasShip && hasInstall) applyNote5InstallPreset("install_only");
    else applyNote5InstallPreset("both");
  }

  function applyMgmtFeePercentToQuote(
    pct,
    inputEl = null,
    showToastMsg = false,
  ) {
    const q = state.activeQuote;
    if (!q) return;

    const cleanPct = Math.min(100, Math.max(0, Number(pct || 0)));
    q.mgmt_fee_percent = cleanPct;
    q.terms = q.terms || {};
    q.terms.mgmt_fee_percent = cleanPct;

    const mgmtInfo = computeMgmtFeeAmounts(q, cleanPct);
    let foundAny = false;

    (q.sections || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (isMgmtFeeItem(it)) {
          foundAny = true;
          it.item_type = "service_mgmt";
          it._manualMgmtPrice = false;
          it.cost_price = mgmtInfo.cost;
          it.base_price = mgmtInfo.base;
          it._keepExactUnitPrice = false;
          it.unit_price = Math.max(
            0,
            Math.round(mgmtInfo.base * Number(it.adjustment ?? 1)),
          );
          it.total_price = Math.round(
            it.unit_price * Math.max(1, Number(it.quantity || 1)),
          );
          // Mã 28: Không hiển thị tỷ lệ % trong tên hay mô tả của dòng Phí quản lý, thiết kế, vận hành
          const cleanMgmt = sanitizeMgmtFeeText(it);
          it.name_vi = cleanMgmt.name_vi;
          it.specs_text = cleanMgmt.specs_text;
        }
      });
    });

    if (
      !foundAny &&
      showToastMsg &&
      cleanPct > 0 &&
      (q.sections || []).length > 0
    ) {
      const targetSec =
        q.mgmt_fee_mode === "included_in_a"
          ? q.sections[0]
          : q.sections.length > 1
            ? q.sections[q.sections.length - 1]
            : q.sections[0];
      targetSec.items = targetSec.items || [];
      targetSec.items.unshift({
        id: "mgmt-" + Date.now(),
        stt: "1",
        item_type: "service_mgmt",
        included: true,
        merge_group: "",
        name_jp: "現場管理・設計・試運転費",
        name_vi: "Chi phí quản lý, thiết kế, vận hành",
        specs_text: "",
        unit: "Lot/Lần",
        quantity: 1,
        cost_price: mgmtInfo.cost,
        base_price: mgmtInfo.base,
        adjustment: 1,
        unit_price: mgmtInfo.base,
        total_price: mgmtInfo.base,
        remark: "",
      });
      renumberAllSections(q);
      renderFlow2();
      toast(
        `Đã thêm và áp dụng Chi phí quản lý, thiết kế (${cleanPct}% = ${fmtVnd(mgmtInfo.base)} đ)!`,
      );
      return;
    }

    const titleEl = document.getElementById("mgmtFeePctTitle");
    if (titleEl) titleEl.textContent = cleanPct;
    const hintEl = document.getElementById("mgmtFeeCalcHint");
    if (hintEl) {
      hintEl.textContent = `= ${cleanPct}% × ${fmtVnd(mgmtInfo.prodBaseSum)} đ (tổng thiết bị ${mgmtInfo.areaCount > 1 ? `${mgmtInfo.areaCount} khu vực` : "sản xuất"}) = ${fmtVnd(mgmtInfo.base)} đ`;
    }
    [0, 3, 5, 8, 10].forEach((p) => {
      const btn = document.getElementById(`mgmtPctBtn-${p}`);
      if (btn) btn.classList.toggle("btn-navy", Number(cleanPct) === p);
    });

    refreshFlow2PriceDom(inputEl);
    if (showToastMsg) {
      toast(
        `Đã cập nhật tỷ lệ Chi phí quản lý, thiết kế: ${cleanPct}% (${fmtVnd(mgmtInfo.base)} đ)!`,
      );
    }
  }

  function onMgmtFeePercentInput(rawVal, inputEl = null) {
    const q = state.activeQuote;
    if (!q) return;
    const strVal = String(rawVal ?? "").trim();
    if (strVal.includes("-") || Number(strVal) < 0) {
      toast("Tỷ lệ phần trăm không được để giá trị âm (-)!");
      if (inputEl) inputEl.value = 0;
      applyMgmtFeePercentToQuote(0, inputEl, false);
      return;
    }
    if (strVal === "") return;
    const numVal = Math.min(100, Math.max(0, Number(strVal)));
    if (Number.isNaN(numVal)) return;
    applyMgmtFeePercentToQuote(numVal, inputEl, false);
  }

  function onMgmtFeePercentBlur(inputEl) {
    if (!inputEl || !state.activeQuote) return;
    const strVal = String(inputEl.value ?? "").trim();
    if (strVal === "" || Number(strVal) < 0 || Number.isNaN(Number(strVal))) {
      const fallback =
        state.activeQuote.mgmt_fee_percent ??
        state.activeQuote.terms?.mgmt_fee_percent ??
        5;
      inputEl.value = fallback;
      applyMgmtFeePercentToQuote(fallback, inputEl, false);
    }
  }

  function setQuickMgmtFeePercent(pct) {
    const cleanPct = Math.min(100, Math.max(0, Number(pct ?? 5)));
    const inp = document.getElementById("mgmtFeePercentInput");
    if (inp) inp.value = cleanPct;
    applyMgmtFeePercentToQuote(cleanPct, inp, true);
  }

  function findOrCreateServiceSectionB(q, createIfMissing = false) {
    if (!q) return { secB: null, secBIdx: -1 };
    q.sections = q.sections || [];
    let secBIdx = q.sections.findIndex((s) => isOtherGeneralSection(s));
    if (secBIdx < 0) {
      secBIdx = q.sections.findIndex((s, idx) => {
        if (idx === 0) return false;
        const t = `${s.code || ""} ${s.title || ""}`.trim().toLowerCase();
        return t.includes("dịch vụ");
      });
    }
    if (secBIdx < 0) {
      secBIdx = q.sections.findIndex((s, idx) => {
        if (idx === 0) return false;
        const t = `${s.code || ""} ${s.title || ""}`.trim().toLowerCase();
        const hasProdEquip = (s.items || []).some(
          (it) =>
            !isSystemHeaderItem(it) &&
            !isMgmtFeeItem(it) &&
            it.item_type !== "service",
        );
        return (t.startsWith("b.") || t.startsWith("b/")) && !hasProdEquip;
      });
    }
    if (secBIdx < 0 && createIfMissing) {
      const letter = indexToAlpha(q.sections.length);
      const newSecB = {
        id: "sec-other-" + Date.now(),
        code: `${letter}./他Khác`,
        title: `${letter}./他Khác`,
        is_other_section: true,
        showSubtotal: true,
        subtotalLabel: `TOTAL (${letter})`,
        items: [],
      };
      q.sections.push(newSecB);
      normalizeSectionsOrder(q);
      secBIdx = q.sections.indexOf(newSecB);
    }
    return { secB: secBIdx >= 0 ? q.sections[secBIdx] : null, secBIdx };
  }

  function handleMgmtFeeModeChange(mode) {
    const q = state.activeQuote;
    if (!q) return;
    const cleanMode =
      mode === "included_in_a" ? "included_in_a" : "separate_to_b";
    q.mgmt_fee_mode = cleanMode;
    q.sections = q.sections || [];

    const mgmtInfo = computeMgmtFeeAmounts(q);
    const defaultMgmtCost = mgmtInfo.cost;
    const defaultMgmtBase = mgmtInfo.base;
    const mgmtPct = mgmtInfo.pct;

    if (cleanMode === "separate_to_b") {
      // Phương án 1: Chỉ đặt 1 dòng Phí QL/TK tại mục B. Khác; loại bỏ dòng Phí QL/TK ở các mục sản xuất A
      const { secB, secBIdx } = findOrCreateServiceSectionB(q, true);
      q.sections.forEach((sec, idx) => {
        if (idx !== secBIdx) {
          sec.items = (sec.items || []).filter((it) => !isMgmtFeeItem(it));
        }
      });
      if (secB) {
        secB.items = secB.items || [];
        const existingInB = secB.items.find((it) => isMgmtFeeItem(it));
        if (!existingInB) {
          secB.items.unshift({
            id: "mgmt-b-" + Date.now(),
            stt: "1",
            item_type: "service_mgmt",
            mgmt_role: "primary_b",
            included: true,
            merge_group: "",
            name_jp: "現場管理・設計・試運転費",
            name_vi: "Thiết kế, quản lí, vận hành",
            specs_text: "",
            unit: "Lot/Lần",
            quantity: 1,
            cost_price: defaultMgmtCost,
            base_price: defaultMgmtBase,
            adjustment: 1,
            unit_price: defaultMgmtBase,
            total_price: defaultMgmtBase,
            remark: "",
          });
        } else {
          existingInB.mgmt_role = "primary_b";
          existingInB.name_vi = "Thiết kế, quản lí, vận hành";
        }
      }
      renumberAllSections(q);
      recalcActiveQuoteTotals();
      renderFlow2();
      toast(
        `Phương án 1: Đã tách Phí QL & Thiết kế (${mgmtPct}% = ${fmtVnd(defaultMgmtBase)} đ) sang mục B. Khác (Tổng sau thuế không đổi).`,
      );
    } else {
      // Phương án 2: Chỉ đặt 1 dòng Phí QL/TK gộp chung trong mục Sản xuất A; bỏ dòng Phí QL/TK khỏi mục B
      q.sections.forEach((sec, idx) => {
        if (idx > 0) {
          sec.items = (sec.items || []).filter((it) => !isMgmtFeeItem(it));
        }
      });
      if (q.sections[0]) {
        q.sections[0].items = q.sections[0].items || [];
        const existingInA = q.sections[0].items.find((it) => isMgmtFeeItem(it));
        if (!existingInA) {
          q.sections[0].items.push({
            id: "mgmt-a-" + Date.now(),
            stt: String(q.sections[0].items.length + 1),
            item_type: "service_mgmt",
            mgmt_role: "primary_a",
            included: true,
            merge_group: "",
            name_jp: "現場管理・設計・試運転費",
            name_vi: "Chi phí quản lý, thiết kế, vận hành",
            specs_text: "",
            unit: "Lot/Lần",
            quantity: 1,
            cost_price: defaultMgmtCost,
            base_price: defaultMgmtBase,
            adjustment: 1,
            unit_price: defaultMgmtBase,
            total_price: defaultMgmtBase,
            remark: "",
          });
        } else {
          existingInA.mgmt_role = "primary_a";
          existingInA.name_vi = "Chi phí quản lý, thiết kế, vận hành";
        }
      }
      renumberAllSections(q);
      recalcActiveQuoteTotals();
      renderFlow2();
      toast(
        `Phương án 2: Đã gộp Phí QL & Thiết kế (${mgmtPct}% = ${fmtVnd(defaultMgmtBase)} đ) vào mục A (Tổng sau thuế không đổi).`,
      );
    }
  }

  function setQuickAddSelection(selectId, val) {
    state.quickAddSelectedIds = state.quickAddSelectedIds || {};
    if (selectId) {
      state.quickAddSelectedIds[selectId] = String(val ?? "");
    }
  }

  function quickAddEquipment(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel || !state.activeQuote) return;
    const eqId = Number(sel.value);
    const eq = state.equipment.find((e) => e.id === eqId);
    if (!eq) return;

    // Giữ nguyên mục vừa chọn trên tất cả các ô select thêm nhanh (không bị nhảy về mục đầu tiên sau khi render lại)
    state.quickAddSelectedIds = state.quickAddSelectedIds || {};
    [
      "quickAddInstSelect",
      "quickAddFanPumpSelect",
      "quickAddServiceSelect",
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.value !== undefined && el.value !== "") {
        state.quickAddSelectedIds[id] = String(el.value);
      }
    });
    state.quickAddSelectedIds[selectId] = String(eq.id);

    const q = state.activeQuote;
    if (!q.sections || q.sections.length === 0) {
      q.sections = [
        { id: "sec-1", code: "", title: "", showSubtotal: false, items: [] },
      ];
    }

    // Mã 01: Tôn trọng đúng Khu vực / Nhóm đích người dùng đang chọn!
    const targetSelect = document.getElementById("quickAddTargetSectionSelect");
    const chosenIdx = targetSelect
      ? Number(targetSelect.value)
      : Number(state.quickAddTargetSecIdx || 0);
    const targetSecIdx = Math.min(
      Math.max(0, Number.isFinite(chosenIdx) ? chosenIdx : 0),
      q.sections.length - 1,
    );
    state.quickAddTargetSecIdx = targetSecIdx;
    const sec = q.sections[targetSecIdx];
    const secName = sec.title || sec.code || `Khu vực ${targetSecIdx + 1}`;

    // Mã 03: Chỉ gắn cảnh báo "đã gồm mặc định" nếu CHÍNH khu vực đích này đang có hệ tháp
    const targetHasTower = sectionHasTower(sec);
    const isAlreadyIncludedInTarget = Boolean(
      eq.is_default_included &&
      targetHasTower &&
      !(sec.excluded_default_insts && sec.excluded_default_insts[eq.id]),
    );

    if (isAlreadyIncludedInTarget) {
      toast(
        `Lưu ý: "${eq.name_vi}" đã gồm mặc định (${eq.default_qty} cái) trong hệ tháp tại "${secName}". Đã gắn nhãn mua thêm ngoài gói mặc định!`,
      );
    }

    sec.items = sec.items || [];
    const nextStt = String(sec.items.length + 1);
    sec.items.push({
      id: "item-" + Date.now(),
      stt: nextStt,
      item_type: eq.category,
      included: true,
      merge_group: "",
      name_jp: eq.name_jp || "",
      name_vi:
        eq.name_vi +
        (isAlreadyIncludedInTarget ? " (Mua thêm ngoài gói mặc định)" : ""),
      specs_text: eq.specs || "",
      unit: eq.unit || "Pc/Cái",
      quantity: 1,
      cost_price: eq.cost_price || 0,
      base_price: eq.base_price || 0,
      adjustment: 1,
      unit_price: eq.base_price || 0,
      total_price: eq.base_price || 0,
      remark: eq.origin_note || "",
      sub_lines: [],
    });

    renumberSectionItems(sec);
    recalcActiveQuoteTotals();
    renderFlow2();
    toast(`Đã thêm "${eq.name_vi}" vào "${secName}"!`);
  }

  function updateSectionField(sIdx, field, val) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec) return;
    sec[field] = val;
    if (field === "title") {
      sec.code = val;
      const sel = document.getElementById("quickAddTargetSectionSelect");
      if (sel && sel.options[sIdx]) {
        const secLetter = getSectionLetterPrefix(sec, sIdx);
        sel.options[sIdx].textContent =
          `[${secLetter}] ${val || `Khu vực ${secLetter}`} (${(sec.items || []).filter((x) => x.included !== false && !isSystemHeaderItem(x)).length} mục)`;
      }
    }
    if (field === "showSubtotal") renderFlow2();
  }

  function addSection() {
    if (!state.activeQuote) return;
    state.activeQuote.sections = state.activeQuote.sections || [];
    // Mã 27: Chèn khu vực mới TRƯỚC nhóm "Khác" (chi phí chung) để "Khác" luôn ở cuối cùng
    const firstOtherIdx = state.activeQuote.sections.findIndex((s) =>
      isOtherGeneralSection(s),
    );
    const insertAt =
      firstOtherIdx >= 0 ? firstOtherIdx : state.activeQuote.sections.length;
    const letter = indexToAlpha(insertAt);
    const title = `${letter}./ Khu vực ${letter}`;
    const newSec = {
      id: "sec-" + Date.now(),
      code: `${letter}.`,
      title,
      showSubtotal: true,
      subtotalLabel: `TOTAL (${letter})`,
      items: [],
    };
    state.activeQuote.sections.splice(insertAt, 0, newSec);
    state.quickAddTargetSecIdx = insertAt;
    normalizeSectionsOrder(state.activeQuote);
    renderFlow2();
    toast(`Đã tạo "${newSec.title}" và chọn sẵn làm đích thêm nhanh!`);
  }

  function removeSection(sIdx) {
    if (!state.activeQuote) return;
    const sec = state.activeQuote.sections?.[sIdx];
    if (!sec) return;

    if ((state.activeQuote.sections || []).length <= 1) {
      toast(
        "Báo giá phải có ít nhất 1 nhóm hạng mục, không thể xóa nhóm cuối cùng!",
      );
      return;
    }

    const secTitle = (sec.title || sec.code || `Nhóm #${sIdx + 1}`).trim();
    const itemCount = (sec.items || []).length;

    openConfirmModal({
      title: `${iconSvg("alert")} Xác Nhận Xóa Nhóm Hạng Mục`,
      okText: `${iconSvg("trash")} Xác nhận Xóa Nhóm`,
      isDanger: true,
      messageHtml: `
        Bạn có chắc chắn muốn xóa nhóm <strong>${esc(secTitle)}</strong> không?
        ${
          itemCount > 0
            ? `
          <div style="background:#fff5f5;border:1px solid #fecaca;border-radius:8px;padding:10px 12px;margin-top:10px;font-size:13px;color:#991b1b;">
            ${iconSvg("alert")} Nhóm này hiện đang có <strong>${itemCount}</strong> hạng mục. Tất cả hạng mục bên trong nhóm này sẽ bị xóa!
          </div>
        `
            : ""
        }
      `,
      onConfirm: () => {
        state.activeQuote.sections.splice(sIdx, 1);
        if (state.quickAddTargetSecIdx >= state.activeQuote.sections.length) {
          state.quickAddTargetSecIdx = Math.max(
            0,
            state.activeQuote.sections.length - 1,
          );
        }
        state.selectedGroupItemKeys = [];
        recalcActiveQuoteTotals();
        renderFlow2();
        toast(`Đã xóa nhóm "${secTitle}" & cập nhật lại tổng.`);
      },
    });
  }

  function addBlankItem(sIdx) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec) return;
    sec.items = sec.items || [];
    sec.items.push({
      id: "item-" + Date.now(),
      stt: String(sec.items.length + 1),
      item_type: "custom",
      included: true,
      merge_group: "",
      name_jp: "",
      name_vi: "Hạng mục mới",
      specs_text: "",
      unit: "Pc/Cái",
      quantity: 1,
      cost_price: 0,
      base_price: 0,
      adjustment: 1,
      unit_price: 0,
      total_price: 0,
      remark: "",
      sub_lines: [],
    });
    renumberSectionItems(sec);
    renderFlow2();
  }

  function removeItem(sIdx, iIdx) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec) return;
    const it = sec.items?.[iIdx];
    if (!it) return;

    const itemName = (
      it.name_vi ||
      it.name_jp ||
      `Hạng mục #${iIdx + 1}`
    ).trim();
    const itemStt = it.stt ? `STT ${it.stt} - ` : "";

    openConfirmModal({
      title: `${iconSvg("alert")} Xác Nhận Xóa Hạng Mục`,
      okText: `${iconSvg("trash")} Xác nhận Xóa Hạng Mục`,
      isDanger: true,
      messageHtml: `
        Bạn có chắc chắn muốn xóa hạng mục <strong>${esc(itemStt)}${esc(itemName)}</strong> khỏi bảng báo giá không?
      `,
      onConfirm: () => {
        sec.items.splice(iIdx, 1);
        renumberSectionItems(sec);
        state.selectedGroupItemKeys = [];
        recalcActiveQuoteTotals();
        renderFlow2();
        toast(
          `Đã xóa hạng mục "${itemName}" & tự động đánh lại STT, tính lại phí, VAT.`,
        );
      },
    });
  }

  function addSystemHeaderItem(sIdx) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec) return;
    sec.items = sec.items || [];
    const curHeaderCount = sec.items.filter((x) => isAnySystemHeader(x)).length;
    const nextNum = curHeaderCount + 1;
    const nextCode = getNextSystemHeaderCode(sec, sIdx);
    const hdr = makeSystemHeaderObject(nextCode, `Hệ ${nextNum} –`);
    // Nếu chưa có tiêu đề hệ nào trong nhóm mà đã có thiết bị -> chèn lên đầu nhóm để làm tiêu đề cho Hệ 1 luôn; còn lại nối cuối để bắt đầu Hệ mới
    if (curHeaderCount === 0 && sec.items.length > 0) {
      sec.items.unshift(hdr);
    } else {
      sec.items.push(hdr);
    }
    renumberSectionItems(sec, false, sIdx);
    renderFlow2();
    toast(
      `Đã thêm tiêu đề hệ "${hdr.stt} – ${hdr.name_vi}" (dùng mũi tên ▲▼ để điều chỉnh vị trí nếu cần).`,
    );
  }

  function resetSectionStt(sIdx) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec) return;
    renumberSectionItems(sec, true, sIdx);
    renderFlow2();
    toast("Đã đánh lại STT tự động (1, 2, 3...) theo từng hệ trong nhóm này!");
  }

  function moveItemInSection(sIdx, iIdx, delta) {
    const sec = state.activeQuote?.sections?.[sIdx];
    if (!sec || !Array.isArray(sec.items)) return;
    const targetIdx = iIdx + Number(delta || 0);
    if (targetIdx < 0 || targetIdx >= sec.items.length) return;
    const [moved] = sec.items.splice(iIdx, 1);
    sec.items.splice(targetIdx, 0, moved);
    renumberSectionItems(sec, false, sIdx);
    state.selectedGroupItemKeys = [];
    renderFlow2();
  }

  function convertItemToSystemHeader(
    sIdx,
    iIdx,
    normalizedStt,
    focusNameInput = false,
  ) {
    const sec = state.activeQuote?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it) return;
    if (!it._prev_item_snapshot) {
      it._prev_item_snapshot = {
        item_type: it.item_type || "custom",
        unit: it.unit || "Pc/Cái",
        quantity: it.quantity || 1,
        cost_price: it.cost_price ?? 0,
        base_price: it.base_price ?? 0,
        adjustment: it.adjustment ?? 1,
        unit_price: it.unit_price ?? 0,
        total_price: it.total_price ?? 0,
        specs_text: it.specs_text || "",
        remark: it.remark || "",
        merge_group: it.merge_group || "",
      };
    }
    it.item_type = "system_header";
    it.stt = normalizedStt;
    it.stt_custom = true;
    it.merge_group = "";
    it.unit = "";
    it.quantity = 0;
    it.cost_price = 0;
    it.base_price = 0;
    it.adjustment = 1;
    it.unit_price = 0;
    it.total_price = 0;
    if (
      !String(it.name_vi || "").trim() ||
      String(it.name_vi || "").trim() === "Hạng mục mới"
    ) {
      it.name_vi = `Hệ ${normalizedStt.replace(/\.$/, "")} –`;
    }
    renumberSectionItems(sec, false, sIdx);
    recalcActiveQuoteTotals();
    renderFlow2();
    if (focusNameInput) {
      const nameEl = document.getElementById(`sys-hdr-name-${sIdx}-${iIdx}`);
      if (nameEl) {
        nameEl.focus();
        nameEl.select();
      }
    }
    toast(
      `Đã chuyển dòng STT "${normalizedStt}" thành Tiêu đề Hệ! (Các dòng bên dưới tự đánh lại STT 1, 2, 3...)`,
    );
  }

  function convertSystemHeaderToItem(sIdx, iIdx) {
    const sec = state.activeQuote?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it || !isSystemHeaderItem(it)) return;
    const snap = it._prev_item_snapshot;
    if (snap) {
      it.item_type = snap.item_type || "custom";
      it.unit = snap.unit || "Pc/Cái";
      it.quantity = snap.quantity || 1;
      it.cost_price = snap.cost_price ?? 0;
      it.base_price = snap.base_price ?? 0;
      it.adjustment = snap.adjustment ?? 1;
      it.unit_price = snap.unit_price ?? 0;
      it.total_price = snap.total_price ?? 0;
      it.specs_text = snap.specs_text || "";
      it.remark = snap.remark || "";
      it.merge_group = snap.merge_group || "";
      delete it._prev_item_snapshot;
    } else {
      it.item_type = "custom";
      it.unit = "Pc/Cái";
      it.quantity = 1;
      it.cost_price = 0;
      it.base_price = 0;
      it.adjustment = 1;
      it.unit_price = 0;
      it.total_price = 0;
    }
    it.stt = "";
    it.stt_custom = false;
    renumberSectionItems(sec, false, sIdx);
    recalcActiveQuoteTotals();
    renderFlow2();
    toast("Đã chuyển Tiêu đề Hệ về hạng mục thông thường!");
  }

  function updateItemStt(sIdx, iIdx, val) {
    const it = state.activeQuote?.sections?.[sIdx]?.items?.[iIdx];
    if (!it) return;
    const str = String(val ?? "");
    it.stt = str;
    it.stt_custom = Boolean(str.trim());
  }

  function commitItemStt(sIdx, iIdx, val, fromEnter = false) {
    const sec = state.activeQuote?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it) return;
    const raw = String(val ?? "").trim();
    if (!raw) {
      it.stt = "";
      it.stt_custom = false;
      if (!isSystemHeaderItem(it)) {
        renumberSectionItems(sec, false, sIdx);
        renderFlow2();
      }
      return;
    }
    if (isSystemHeaderItem(it)) {
      const nextStt = isSystemHeaderSttPattern(raw)
        ? normalizeSystemHeaderStt(raw)
        : raw;
      it.stt = nextStt;
      it.stt_custom = true;
      if (nextStt !== raw) renderFlow2();
      return;
    }
    if (isSystemHeaderSttPattern(raw)) {
      const normalized = normalizeSystemHeaderStt(raw);
      it.stt = normalized;
      it.stt_custom = true;
      // Giữ nguyên 100% giá cả, ĐVT, SL, thông số của dòng; đồng thời tự nhận diện làm Tiêu đề Hệ & đánh lại STT 1, 2, 3... cho các dòng bên dưới
      renumberSectionItems(sec, false, sIdx);
      recalcActiveQuoteTotals();
      renderFlow2();
      toast(
        `Đã đặt STT "${normalized}" làm Tiêu đề Hệ (giữ nguyên đầy đủ giá cả & tự đánh lại STT 1, 2, 3... bên dưới).`,
      );
      return;
    }
    it.stt = raw;
    it.stt_custom = true;
    renumberSectionItems(sec, false, sIdx);
    renderFlow2();
  }

  function updateItemField(sIdx, iIdx, field, val) {
    const it = state.activeQuote?.sections?.[sIdx]?.items?.[iIdx];
    if (!it) return;
    it[field] = val;
  }

  function refreshFlow2PriceDom(excludeInputEl = null) {
    const q = state.activeQuote;
    if (!q) return;
    recalcActiveQuoteTotals();
    const showCost = state.permissions.canViewCost;

    (q.sections || []).forEach((sec, sIdx) => {
      (sec.items || []).forEach((it, iIdx) => {
        const adjEl = document.getElementById(`input-adj-${sIdx}-${iIdx}`);
        if (adjEl && adjEl !== excludeInputEl) {
          adjEl.value = it.adjustment ?? 1;
        }
        if (adjEl) {
          const f = Number(it.adjustment ?? 1);
          adjEl.style.color =
            f < 1 ? "var(--red)" : f > 1 ? "var(--green)" : "inherit";
        }

        const unitEl = document.getElementById(`input-unit-${sIdx}-${iIdx}`);
        if (unitEl && unitEl !== excludeInputEl) {
          unitEl.value = it.unit_price || 0;
        }

        const baseEl = document.getElementById(`input-base-${sIdx}-${iIdx}`);
        if (baseEl && baseEl !== excludeInputEl) {
          baseEl.value = it.base_price || 0;
        }

        const costEl = document.getElementById(`input-cost-${sIdx}-${iIdx}`);
        if (costEl && costEl !== excludeInputEl) {
          costEl.value = it.cost_price || 0;
        }

        const diffHint = document.getElementById(
          `adj-diff-hint-${sIdx}-${iIdx}`,
        );
        if (diffHint) {
          const diffAmt = (it.unit_price || 0) - (it.base_price || 0);
          diffHint.style.color =
            diffAmt < 0
              ? "var(--red)"
              : diffAmt > 0
                ? "var(--green)"
                : "var(--muted)";
          diffHint.textContent =
            diffAmt === 0
              ? "Giá gốc (×1)"
              : `${diffAmt > 0 ? "+" : ""}${fmtVnd(diffAmt)} đ`;
        }

        const belowCostEl = document.getElementById(
          `below-cost-${sIdx}-${iIdx}`,
        );
        if (belowCostEl) {
          const isBelow =
            it.included !== false &&
            showCost &&
            it.cost_price &&
            it.unit_price < it.cost_price;
          belowCostEl.style.display = isBelow ? "block" : "none";
        }

        const cellTotal = document.getElementById(`cell-total-${sIdx}-${iIdx}`);
        if (cellTotal)
          cellTotal.innerHTML =
            it.included !== false
              ? fmtVnd(it.total_price)
              : '<span style="color:#94a3b8;">0</span>';
      });

      const secSub = document.getElementById(`sec-subtotal-${sIdx}`);
      if (secSub) secSub.textContent = fmtVnd(sec.subtotal);
    });

    const allItems = (q.sections || [])
      .flatMap((s) => s.items || [])
      .filter((x) => x.included !== false && !isSystemHeaderItem(x));
    const firstFactor =
      allItems.length > 0 ? Number(allItems[0].adjustment ?? 1) : 1;
    const isUniform =
      allItems.length > 0 &&
      allItems.every(
        (it) => Math.abs(Number(it.adjustment ?? 1) - firstFactor) < 0.0001,
      );

    const badgeEl = document.getElementById("bulkFactorStatusBadge");
    if (badgeEl) {
      badgeEl.className = `status-pill ${isUniform ? "status-approved" : "status-pending_approval"}`;
      badgeEl.textContent = isUniform
        ? `Đang đồng bộ tất cả: ×${firstFactor}`
        : "Đang tùy chỉnh riêng từng hạng mục";
    }
    const bulkInput = document.getElementById("bulkFactorInput");
    if (bulkInput && bulkInput !== excludeInputEl && isUniform) {
      bulkInput.value = firstFactor;
    }

    const sumCost = document.getElementById("sumCostVal");
    if (sumCost)
      sumCost.innerHTML = `<strong>${fmtVnd(q.subtotal_cost)} VND</strong>`;
    const sumBase = document.getElementById("sumBaseVal");
    if (sumBase) sumBase.textContent = `${fmtVnd(q.subtotal_base)} VND`;
    const sumDiff = document.getElementById("sumDiffVal");
    if (sumDiff) {
      const diff = q.subtotal_before_tax - q.subtotal_base;
      sumDiff.style.color = diff < 0 ? "var(--red)" : "var(--green)";
      sumDiff.textContent = `${diff >= 0 ? "+" : ""}${fmtVnd(diff)} VND`;
    }
    const sumPre = document.getElementById("sumPreTaxVal");
    if (sumPre) sumPre.textContent = `${fmtVnd(q.subtotal_before_tax)} VND`;
    const sumVatLabel = document.getElementById("sumVatLabel");
    if (sumVatLabel)
      sumVatLabel.textContent = `Thuế GTGT (TAX VAT ${q.vat_percent}%)`;
    const sumVat = document.getElementById("sumVatVal");
    if (sumVat) sumVat.textContent = `${fmtVnd(q.vat_amount)} VND`;
    const sumPost = document.getElementById("sumPostTaxVal");
    if (sumPost) sumPost.textContent = `${fmtVnd(q.total_after_tax)} VND`;
    [0, 5, 8, 10].forEach((pct) => {
      const btn = document.getElementById(`vatPresetBtn-${pct}`);
      if (btn) btn.classList.toggle("btn-navy", Number(q.vat_percent) === pct);
    });
    const sumMargin = document.getElementById("sumMarginVal");
    if (sumMargin) {
      const margin = q.subtotal_before_tax - q.subtotal_cost;
      const pct =
        q.subtotal_before_tax > 0
          ? Math.round((margin / q.subtotal_before_tax) * 100)
          : 0;
      sumMargin.innerHTML = `<strong>${margin >= 0 ? "+" : ""}${fmtVnd(margin)} VND</strong> (${pct}%)`;
    }
    const mgmtHint = document.getElementById("mgmtFeeCalcHint");
    if (mgmtHint) {
      const mgmtInfo = computeMgmtFeeAmounts(q);
      mgmtHint.textContent = `= ${mgmtInfo.pct}% × ${fmtVnd(mgmtInfo.prodBaseSum)} đ (tổng thiết bị ${mgmtInfo.areaCount > 1 ? `${mgmtInfo.areaCount} khu vực` : "sản xuất"}) = ${fmtVnd(mgmtInfo.base)} đ`;
    }
  }

  function updateItemPriceCalc(sIdx, iIdx, field, rawVal, inputEl = null) {
    const q = state.activeQuote;
    const it = q?.sections?.[sIdx]?.items?.[iIdx];
    if (!it) return;

    const strVal = String(rawVal ?? "").trim();
    if (strVal.includes("-") || Number(strVal) < 0) {
      toast("Giá và hệ số điều chỉnh không được để giá trị âm (-)!");
      const fallback =
        field === "quantity" ? 1 : field === "adjustment" ? 1 : 0;
      if (inputEl) inputEl.value = fallback;
      rawVal = String(fallback);
    } else if (strVal === "") {
      return;
    }

    const numVal = Math.max(0, Number(rawVal || 0));

    // Nếu người dùng tự gõ đè Giá gốc cơ bản của chính dòng Phí QL/TK -> đánh dấu dòng đó nhập tay riêng (không tắt auto-calc của dòng khác)
    if (field === "base_price" && isMgmtFeeItem(it)) {
      it._manualMgmtPrice = true;
    }

    if (field === "quantity") {
      it.quantity = Math.max(1, Math.round(numVal));
    } else if (field === "cost_price") {
      it.cost_price = Math.max(0, Math.round(numVal));
    } else if (field === "base_price") {
      it.base_price = Math.max(0, Math.round(numVal));
      it._keepExactUnitPrice = false;
      it.unit_price = Math.max(
        0,
        Math.round(it.base_price * Number(it.adjustment ?? 1)),
      );
    } else if (field === "adjustment") {
      it.adjustment = Math.max(0, numVal);
      it._keepExactUnitPrice = false;
      it.unit_price = Math.max(
        0,
        Math.round(Number(it.base_price || 0) * it.adjustment),
      );
    } else if (field === "unit_price") {
      it.unit_price = Math.max(0, Math.round(numVal));
      it._keepExactUnitPrice = true;
      const base = Number(it.base_price || 0);
      it.adjustment = base > 0 ? Number((it.unit_price / base).toFixed(4)) : 1;
    }

    refreshFlow2PriceDom(inputEl);
  }

  function handleItemPriceBlur(sIdx, iIdx, field, inputEl) {
    const it = state.activeQuote?.sections?.[sIdx]?.items?.[iIdx];
    if (!it || !inputEl) return;
    const strVal = String(inputEl.value ?? "").trim();
    if (strVal === "" || Number(strVal) < 0 || Number.isNaN(Number(strVal))) {
      const fallback =
        field === "quantity"
          ? it.quantity || 1
          : field === "adjustment"
            ? (it.adjustment ?? 1)
            : it[field] || 0;
      inputEl.value = Math.max(0, fallback);
      updateItemPriceCalc(sIdx, iIdx, field, inputEl.value, inputEl);
    }
  }

  function applyBulkFactorToAll(rawVal, inputEl = null, showToastMsg = false) {
    const q = state.activeQuote;
    if (!q) return;

    const strVal = String(rawVal ?? "").trim();
    if (strVal.includes("-") || Number(strVal) < 0) {
      toast("Hệ số chênh lệch không được để giá trị âm (-)!");
      if (inputEl) inputEl.value = 1;
      rawVal = "1";
    } else if (strVal === "") {
      return;
    }

    const factor = Math.max(0, Number(rawVal));
    if (Number.isNaN(factor)) return;

    q.bulk_factor = factor;
    (q.sections || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (isSystemHeaderItem(it)) return;
        it.adjustment = factor;
        it._keepExactUnitPrice = false;
        it.unit_price = Math.max(
          0,
          Math.round(Number(it.base_price || 0) * factor),
        );
      });
    });

    refreshFlow2PriceDom(inputEl);
    if (showToastMsg) {
      toast(`Đã áp dụng hệ số chênh lệch ×${factor} cho tất cả hạng mục!`);
    }
  }

  function handleBulkFactorBlur(inputEl) {
    if (!inputEl || !state.activeQuote) return;
    const strVal = String(inputEl.value ?? "").trim();
    if (strVal === "" || Number(strVal) < 0 || Number.isNaN(Number(strVal))) {
      inputEl.value = state.activeQuote.bulk_factor ?? 1;
    }
  }

  function setQuickBulkFactor(factor) {
    const safeFactor = Math.max(0, Number(factor || 1));
    const bulkInput = document.getElementById("bulkFactorInput");
    if (bulkInput) bulkInput.value = safeFactor;
    applyBulkFactorToAll(safeFactor, bulkInput, true);
  }

  function onVatPercentInput(rawVal, inputEl = null) {
    const q = state.activeQuote;
    if (!q) return;
    const strVal = String(rawVal ?? "").trim();
    if (strVal.includes("-") || Number(strVal) < 0) {
      if (inputEl) inputEl.value = 0;
      q.vat_percent = 0;
    } else if (strVal === "") {
      q.vat_percent = 0;
    } else {
      q.vat_percent = Math.min(100, Math.max(0, Number(strVal)));
    }
    refreshFlow2PriceDom(inputEl);
  }

  function setQuickVatPercent(pct) {
    const q = state.activeQuote;
    if (!q) return;
    q.vat_percent = Math.max(0, Number(pct || 0));
    const inp = document.getElementById("vatPercentInput");
    if (inp) inp.value = q.vat_percent;
    refreshFlow2PriceDom(inp);
  }

  function addSubLine(sIdx, iIdx) {
    const it = state.activeQuote?.sections?.[sIdx]?.items?.[iIdx];
    if (!it) return;
    it.sub_lines = it.sub_lines || [];
    it.sub_lines.push({
      text: "   + Hạng mục / thông số đi kèm",
      right_text: "",
      remark: "",
    });
    renderFlow2();
  }

  function updateSubLine(sIdx, iIdx, slIdx, field, val) {
    const sl =
      state.activeQuote?.sections?.[sIdx]?.items?.[iIdx]?.sub_lines?.[slIdx];
    if (!sl) return;
    sl[field] = val;
  }

  function removeSubLine(sIdx, iIdx, slIdx) {
    const q = state.activeQuote;
    const sec = q?.sections?.[sIdx];
    const it = sec?.items?.[iIdx];
    if (!it || !it.sub_lines) return;
    const removed = it.sub_lines[slIdx];

    // Mã 04: Nếu xóa dòng cấu phần chính (Quạt, Bơm, Tủ điện, Stage) khỏi gói tower_bundle -> trừ đúng giá cấu phần đó!
    if (
      it.item_type === "tower_bundle" &&
      removed &&
      removed.component_key &&
      ["fan", "pump", "panel", "stage"].includes(removed.component_key)
    ) {
      const ck = removed.component_key;
      const bd = hydrateTowerBundleBreakdown(it, q, sec);
      if (bd && bd[ck]) {
        bd[ck].included = false;
        it.sub_lines = it.sub_lines.filter((sl) => sl.component_key !== ck);
        recomputeTowerBundleFromBreakdown(it);
        recalcActiveQuoteTotals();
        renderFlow2();
        toast(
          `Đã xóa "${bd[ck].shortLabel}" khỏi gói (-${fmtVnd(bd[ck].base)} đ) — đã tự động tính lại tổng & phí QL/TK!`,
        );
        return;
      }
    }

    it.sub_lines.splice(slIdx, 1);
    renderFlow2();
  }

  function createBlankQuoteTemplate(templateType) {
    const today = new Date(Date.now() + 7 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const seq = String(state.quotations.length + 30).padStart(3, "0");
    const baseCode = `2601-${seq}`;
    const quoteNumber = `${baseCode}-01`;

    if (templateType === "standalone") {
      state.activeQuote = {
        id: null,
        quote_number: quoteNumber,
        base_code: baseCode,
        revision: 1,
        quote_date: today,
        doc_title: "御見積 BÁO GIÁ",
        flow_type: "detailed",
        layout_template: "standalone",
        mgmt_fee_mode: "included_in_a",
        status: "draft",
        customer_name: "CÔNG TY KHÁCH HÀNG",
        customer_address: "",
        customer_phone: "",
        customer_contact: "Mr. / Mrs.",
        project_name: "",
        install_location: "",
        lead_time_days: 180,
        lead_time_note: "Ngày (Kể từ ngày nhận cọc)",
        kkvn_address: "KCN Hòa Bình, Huyện Thủ Thừa. Tỉnh Long An",
        stamp_type: "longan",
        approver_name: "Mr Yamanaka Masayuki",
        approver_phone: "0908-687-147",
        pic_username: state.currentUser?.username || "",
        pic_name: state.currentUser?.full_name || "Mr Bảo Trường",
        pic_phone: state.currentUser?.phone || "0898-687-331",
        signer_name: "NGUYỄN BẢO TRƯỜNG",
        vat_percent: 0,
        sections: [
          {
            id: "sec-main",
            code: "",
            title: "",
            showSubtotal: false,
            subtotalLabel: "",
            items: [
              {
                id: "item-1",
                stt: "1",
                item_type: "fan",
                name_jp: "排気ファン",
                name_vi: "Quạt hút   #7 RFT-RB          (FRP)",
                specs_text:
                  "850 CMM   1500 Pa   45 Kw, 3phase ,380V,50Hz, 4P,IE3",
                unit: "Pc/Cái",
                quantity: 1,
                cost_price: 389100000,
                base_price: 778200000,
                adjustment: 1,
                unit_price: 778200000,
                total_price: 778200000,
                remark: "KYOWA JP",
                sub_lines: [],
              },
            ],
          },
        ],
        terms: {
          validity_days: 30,
          delivery_place_vi: "Tại công trình",
          delivery_place_jp: "工事現場で引き渡し",
          delivery_days: 180,
          warranty_months: 12,
          note_5_vi:
            "Kích thước tháp chỉ dùng để tham khảo, kích thước chính xác phụ thuộc vào bản vẽ.",
          payment_lines: [
            "Phương pháp thanh toán: Theo thỏa thuận",
            "支払方法：打ち合わせによる",
          ],
          bank_account_name_vi:
            "Công ty TNHH Kyowa Kako Việt nam / KYOWA KAKO VIETNAM CO.,LTD",
          bank_account_no: "3680022466",
          bank_name_vi: "BIDV - Chi nhánh Tân Bình, Tp.HCM",
          total_label_before_tax: "TOTAL",
        },
      };
    } else {
      state.activeQuote = {
        id: null,
        quote_number: quoteNumber,
        base_code: baseCode,
        revision: 1,
        quote_date: today,
        doc_title: "御見積 BÁO GIÁ BƠM KYOWA",
        flow_type: "detailed",
        layout_template: "grouped_areas",
        mgmt_fee_mode: "included_in_a",
        status: "draft",
        customer_name: "CÔNG TY KHÁCH HÀNG",
        customer_address: "",
        customer_phone: "",
        customer_contact: "Mr. / Mrs.",
        project_name: "Thay thế thiết bị theo khu vực",
        install_location: "",
        lead_time_days: 120,
        lead_time_note: "ngày (kể từ ngày nhận cọc)",
        kkvn_address: "KCN Hòa Bình, Xã Thủ Thừa. Tỉnh Tây Ninh",
        stamp_type: "tayninh",
        approver_name: "Mr Bảo Trường",
        approver_phone: "0898-687-331",
        pic_username: state.currentUser?.username || "",
        pic_name: state.currentUser?.full_name || "Mrs Cẩm Tú",
        pic_phone: state.currentUser?.phone || "0908-470-417",
        signer_name: "NGUYỄN BẢO TRƯỜNG",
        vat_percent: 0,
        sections: [
          {
            id: "sec-1",
            code: "I. Khu vực 1 - Tháp xử lý 1",
            title: "I. Khu vực 1 - Tháp xử lý 1",
            showSubtotal: false,
            items: [
              {
                id: "item-1",
                stt: "1",
                item_type: "pump",
                name_jp: "循環ポンプ",
                name_vi: "Bơm tuần hoàn   65 VO              (PVC)",
                specs_text: "385 L/min x 10 m x 2.2 kW",
                unit: "Pc/Cái",
                quantity: 1,
                cost_price: 68000000,
                base_price: 97180000,
                adjustment: 1,
                unit_price: 97180000,
                total_price: 97180000,
                remark: "",
                sub_lines: [],
              },
            ],
          },
          {
            id: "sec-2",
            code: "II. Dịch vụ",
            title: "II. Dịch vụ",
            showSubtotal: false,
            items: [
              {
                id: "item-2",
                stt: "1",
                item_type: "service",
                name_jp: "",
                name_vi: "Phí vận chuyển trong nước",
                specs_text: "",
                unit: "Lot/Lần",
                quantity: 1,
                cost_price: 6000000,
                base_price: 8250000,
                adjustment: 1,
                unit_price: 8250000,
                total_price: 8250000,
                remark: "",
                sub_lines: [],
              },
            ],
          },
        ],
        terms: {
          validity_days: 30,
          delivery_place_vi: "Tại nhà máy khách hàng",
          delivery_place_jp: "工場渡し",
          delivery_days: 120,
          warranty_months: 6,
          note_5_vi:
            "Báo giá trên chỉ áp dụng khi lấy toàn bộ sản phẩm. TH lấy lẻ báo giá sẽ thay đổi.",
          note_5_highlight: true,
          payment_lines: [
            "支払方法：打ち合わせによる",
            "Phương pháp thanh toán: Theo thỏa thuận",
          ],
          bank_account_name_vi: "Công ty TNHH Kyowa Kako Việt nam",
          bank_account_no: "3680022466",
          bank_name_vi: "BIDV - Chi nhánh Tân Bình, Tp.HCM",
          total_label_before_tax: "TOTAL before TAX",
        },
      };
    }

    recalcActiveQuoteTotals();
    markActiveQuoteClean();
    updateActiveQuoteBadge();
    renderFlow2();
    toast("Đã khởi tạo mẫu báo giá mới!");
  }

  let pendingConfirmAction = null;

  // NOTE THUẬT NGỮ: Dùng "Đang soạn" thay cho "Bản nháp" để tránh nhầm với Báo giá căn bản
  const QUOTE_STATUS_LABELS = {
    draft: "Đang soạn",
    pending_approval: "Chờ duyệt",
    approved: "Đã duyệt",
    sent: "Đã gửi",
    rejected: "Cần chỉnh sửa",
    cancelled: "Đã hủy",
    superseded: "Đã thay thế",
  };

  function isBasicQuote(q) {
    return String(q?.flow_type || "").toLowerCase() === "basic";
  }

  function getQuoteTypeBadgeHtml(q, compact = false) {
    if (isBasicQuote(q)) {
      return compact
        ? '<span class="quote-type-badge basic" title="Báo giá căn bản: gửi ngay không cần duyệt, mộc nhỏ, chữ ký người lập, không watermark">Căn bản</span>'
        : '<span class="quote-type-badge basic">Báo giá căn bản</span>';
    }
    return compact
      ? '<span class="quote-type-badge official" title="Báo giá chính thức: cần Giám đốc duyệt trước khi xuất">Chính thức</span>'
      : '<span class="quote-type-badge official">Báo giá chính thức</span>';
  }

  // Mã 22: Phân tách quyền xuất file, mộc & chữ ký, watermark theo loại báo giá và trạng thái
  function getQuoteExportState(q) {
    if (!q) {
      return {
        allowed: false,
        code: "NO_QUOTE",
        isBasic: false,
        stampMode: "none",
        signerMode: "none",
        showWatermark: false,
        reason: "Chưa có báo giá đang mở.",
      };
    }
    if (Number(q.is_deleted || 0) === 1) {
      const actor = q.deleted_by_name || q.deleted_by || "Quản trị viên";
      const at = q.deleted_at ? formatDateTimeVN(q.deleted_at) : "";
      return {
        allowed: false,
        code: "QUOTE_DELETED",
        isBasic: isBasicQuote(q),
        stampMode: "none",
        signerMode: "none",
        showWatermark: false,
        reason: `Báo giá đã bị xóa bởi ${actor}${at ? ` lúc ${at}` : ""}. Không thể xuất file.`,
      };
    }
    if (q.status === "cancelled") {
      const actor = q.cancelled_by_name || q.cancelled_by || "Quản trị viên";
      const at = q.cancelled_at ? formatDateTimeVN(q.cancelled_at) : "";
      return {
        allowed: false,
        code: "QUOTE_CANCELLED",
        isBasic: isBasicQuote(q),
        stampMode: "none",
        signerMode: "none",
        showWatermark: false,
        reason: `Báo giá đã bị hủy bởi ${actor}${at ? ` lúc ${at}` : ""}${q.cancelled_reason ? ` (Lý do: ${q.cancelled_reason})` : ""}. Không thể xuất file.`,
      };
    }
    if (q.status === "superseded") {
      return {
        allowed: false,
        code: "QUOTE_SUPERSEDED",
        isBasic: isBasicQuote(q),
        stampMode: "none",
        signerMode: "none",
        showWatermark: false,
        reason:
          'Báo giá đã chuyển sang "Đã thay thế" (chỉ đọc). Vui lòng mở phiên bản mới nhất để xuất file.',
      };
    }
    if (isBasicQuote(q)) {
      const dp = resolveDeliveryPlace(q.terms);
      if (!dp.validForExport) {
        return {
          allowed: false,
          code: "DELIVERY_PLACE_REQUIRED",
          isBasic: true,
          stampMode: "small",
          signerMode: "creator",
          showWatermark: false,
          reason: dp.exportError,
        };
      }
      return {
        allowed: true,
        code: "OK",
        isBasic: true,
        stampMode: "small",
        signerMode: "creator",
        showWatermark: false,
        reason: "",
      };
    }
    if (q.status === "approved" || q.status === "sent") {
      const dp = resolveDeliveryPlace(q.terms);
      if (!dp.validForExport) {
        return {
          allowed: false,
          code: "DELIVERY_PLACE_REQUIRED",
          isBasic: false,
          stampMode: "standard",
          signerMode: "director",
          showWatermark: true,
          reason: dp.exportError,
        };
      }
      return {
        allowed: true,
        code: "OK",
        isBasic: false,
        stampMode: "standard",
        signerMode: "director",
        showWatermark: true,
        reason: "",
      };
    }
    return {
      allowed: false,
      code: "APPROVAL_REQUIRED",
      isBasic: false,
      stampMode: "none",
      signerMode: "none",
      showWatermark: false,
      reason: "Cần Giám đốc duyệt trước khi xuất",
    };
  }

  function getQuoteStampAndSigner(q) {
    const exp = getQuoteExportState(q);
    if (exp.stampMode === "small") {
      const stampSrc =
        q.stamp_type === "tayninh"
          ? "/assets/stamp_tayninh_small.png"
          : q.stamp_type === "none"
            ? null
            : "/assets/stamp_longan_small.png";
      const ppl = resolveQuotePeople(q);
      const creatorName =
        ppl.creatorName && ppl.creatorName !== "—"
          ? ppl.creatorName
          : q.pic_name || state.currentUser?.full_name || "Người lập";
      return {
        mode: "small",
        stampSrc,
        signerName: creatorName,
        signerTitle: "Người lập báo giá",
        blockReason: "",
      };
    }
    if (exp.stampMode === "standard") {
      const stampSrc =
        q.stamp_type === "tayninh"
          ? "/assets/stamp_tayninh.png"
          : q.stamp_type === "longan"
            ? "/assets/stamp_longan.png"
            : null;
      const directorName =
        q.signer_name && q.signer_name !== q.created_by_name
          ? q.signer_name
          : q.approved_by || q.approver_name || "NGUYỄN BẢO TRƯỜNG";
      return {
        mode: "standard",
        stampSrc,
        signerName: directorName,
        signerTitle: "Giám đốc / Người duyệt",
        blockReason: "",
      };
    }
    return {
      mode: "none",
      stampSrc: null,
      signerName: "",
      signerTitle: "",
      blockReason: exp.reason || "Cần Giám đốc duyệt trước khi xuất",
    };
  }

  // Quyền thao tác theo PIC: xác định chính xác tài khoản PIC hiện tại của báo giá
  function resolveQuotePicUsername(q) {
    if (!q) return "";
    if (!q.id) {
      return String(q.pic_username || state.currentUser?.username || "")
        .trim()
        .toLowerCase();
    }
    const explicit = String(q.pic_username || "")
      .trim()
      .toLowerCase();
    if (explicit) return explicit;
    const picNameRaw = String(q.pic_name || "")
      .trim()
      .toLowerCase();
    if (picNameRaw && Array.isArray(state.users)) {
      const exact = state.users.find(
        (u) =>
          String(u.full_name || "")
            .trim()
            .toLowerCase() === picNameRaw,
      );
      if (exact?.username) return String(exact.username).trim().toLowerCase();
      const fuzzy = state.users.find((u) => {
        const fn = String(u.full_name || "")
          .trim()
          .toLowerCase();
        return fn && (picNameRaw.includes(fn) || fn.includes(picNameRaw));
      });
      if (fuzzy?.username) return String(fuzzy.username).trim().toLowerCase();
    }
    return String(q.created_by || "")
      .trim()
      .toLowerCase();
  }

  function isCurrentUserQuotePic(q) {
    if (!q || !state.currentUser) return false;
    if (!q.id) return true;
    const picUser = resolveQuotePicUsername(q);
    return Boolean(
      picUser &&
      picUser ===
        String(state.currentUser.username || "")
          .trim()
          .toLowerCase(),
    );
  }

  function canUserTransferPic(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (
      [
        "pending_approval",
        "approved",
        "sent",
        "cancelled",
        "superseded",
      ].includes(q.status)
    )
      return false;
    if (!state.currentUser) return false;
    return Boolean(
      state.permissions.canApproveQuote || state.currentUser.role === "admin",
    );
  }

  // Giám đốc đang xem báo giá chính thức Cần chỉnh sửa (chưa phải PIC) -> có thể nhận PIC & bắt đầu sửa trực tiếp
  function canDirectorTakeoverRejected(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (isBasicQuote(q)) return false;
    if (q.status !== "rejected") return false;
    if (!state.currentUser || !state.permissions.canApproveQuote) return false;
    return !isCurrentUserQuotePic(q);
  }

  // Mã 25 + Quyền theo PIC: Giám đốc ĐÃ là PIC xử lý gấp báo giá chính thức ở trạng thái Cần chỉnh sửa
  function isDirectorEmergencyEdit(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (isBasicQuote(q)) return false;
    if (q.status !== "rejected") return false;
    if (!state.currentUser || !state.permissions.canApproveQuote) return false;
    if (!isCurrentUserQuotePic(q)) return false;
    return (
      Number(q.director_edit_mode || 0) === 1 ||
      String(q.created_by || "").toLowerCase() !==
        String(state.currentUser.username || "").toLowerCase()
    );
  }

  function hasDirectorEditedBadge(q) {
    if (!q || isBasicQuote(q)) return false;
    return (
      Number(q.director_edit_mode || 0) === 1 ||
      q.approval_type === "director_edited_approved"
    );
  }

  // Quyền thao tác theo PIC: CHỈ PIC hiện tại mới có quyền sửa, lưu, gửi duyệt (người tạo gốc không có quyền nếu không còn là PIC, kể cả Sales hay Giám đốc/Admin)
  function canUserEditQuote(q) {
    if (!q || !q.id) return true; // Báo giá mới chưa lưu
    if (Number(q.is_deleted || 0) === 1) return false;
    // Mã 17, 21, 24 & 25(6): Khóa chỉnh sửa khi Chờ duyệt, Đã duyệt, Đã gửi, Đã hủy, Đã thay thế (kể cả Admin/Giám đốc)
    if (
      [
        "pending_approval",
        "approved",
        "sent",
        "cancelled",
        "superseded",
      ].includes(q.status)
    )
      return false;
    if (!state.currentUser) return false;
    return isCurrentUserQuotePic(q);
  }

  // Mã 24 + Quyền theo PIC: Khi Chờ duyệt, CHỈ PIC hiện tại (người đã gửi duyệt) mới có quyền Rút về Đang soạn
  function canUserWithdrawQuote(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (q.status !== "pending_approval") return false;
    if (!state.currentUser) return false;
    return isCurrentUserQuotePic(q);
  }

  function markActiveQuoteClean() {
    state.activeQuoteDirty = false;
    state.activeQuoteRemoteUpdate = null;
    try {
      state.activeQuoteSnapshot = state.activeQuote
        ? JSON.parse(JSON.stringify(state.activeQuote))
        : null;
    } catch {
      state.activeQuoteSnapshot = null;
    }
  }

  const CLIENT_DIFF_ENUM_LABELS = {
    flow_type: { basic: "Báo giá căn bản", detailed: "Báo giá chính thức" },
    stamp_type: {
      longan: "Mộc Long An",
      tayninh: "Mộc Tây Ninh",
      none: "Không đóng dấu",
    },
    mgmt_fee_mode: {
      separate_to_b: "Tách riêng sang mục Khác",
      included_in_a: "Gộp trong mục Sản xuất",
    },
    price_display_mode: {
      itemized: "Chi tiết từng thiết bị",
      per_section: "1 giá từng hệ",
      single_total: "1 giá tổng",
      custom_groups: "Gộp nhóm linh hoạt",
    },
    spec_detail_level: {
      basic: "Cơ bản (Gọn)",
      detailed: "Chi tiết (Đầy đủ)",
    },
  };

  // Mã 25(4) + Toàn bộ báo giá: So sánh TẤT CẢ các trường dữ liệu trước và sau theo cấu trúc rõ ràng
  function buildClientQuotationDiffEntries(beforeQ, afterQ) {
    if (!beforeQ || !afterQ) return [];
    const entries = [];
    const fmtEnum = (dict, v) => {
      const s = String(v ?? "").trim();
      return dict && dict[s] ? dict[s] : s || "(trống)";
    };
    const addField = (group, field, bVal, aVal, opts = {}) => {
      if (opts.isMoney) {
        const bNum = Math.round(Number(bVal || 0));
        const aNum = Math.round(Number(aVal || 0));
        if (bNum !== aNum) {
          entries.push({
            group,
            field,
            type: "changed",
            before: `${fmtVnd(bNum)} đ`,
            after: `${fmtVnd(aNum)} đ`,
          });
        }
        return;
      }
      if (opts.isBool) {
        const bBool = Boolean(bVal);
        const aBool = Boolean(aVal);
        if (bBool !== aBool) {
          entries.push({
            group,
            field,
            type: "changed",
            before: bBool ? opts.trueLabel || "Bật" : opts.falseLabel || "Tắt",
            after: aBool ? opts.trueLabel || "Bật" : opts.falseLabel || "Tắt",
          });
        }
        return;
      }
      if (opts.isNum) {
        const bNum = Number(bVal ?? 0);
        const aNum = Number(aVal ?? 0);
        if (bNum !== aNum) {
          const suf = opts.suffix || "";
          entries.push({
            group,
            field,
            type: "changed",
            before: `${bNum}${suf}`,
            after: `${aNum}${suf}`,
          });
        }
        return;
      }
      const bs = opts.enumMap
        ? fmtEnum(opts.enumMap, bVal)
        : String(bVal ?? "").trim();
      const as = opts.enumMap
        ? fmtEnum(opts.enumMap, aVal)
        : String(aVal ?? "").trim();
      if (bs !== as) {
        entries.push({
          group,
          field,
          type: "changed",
          before: bs || "(trống)",
          after: as || "(trống)",
        });
      }
    };

    // 1. Thông tin chung & Hành chính
    addField(
      "Thông tin chung",
      "Số báo giá",
      beforeQ.quote_number,
      afterQ.quote_number,
    );
    addField(
      "Thông tin chung",
      "Ngày báo giá",
      beforeQ.quote_date,
      afterQ.quote_date,
    );
    addField(
      "Thông tin chung",
      "Loại báo giá",
      beforeQ.flow_type,
      afterQ.flow_type,
      { enumMap: CLIENT_DIFF_ENUM_LABELS.flow_type },
    );
    addField(
      "Thông tin chung",
      "Tiêu đề biểu mẫu",
      beforeQ.doc_title,
      afterQ.doc_title,
    );
    addField(
      "Thông tin chung",
      "Thời gian đặt hàng (ngày)",
      beforeQ.lead_time_days,
      afterQ.lead_time_days,
      { isNum: true, suffix: " ngày" },
    );
    addField(
      "Thông tin chung",
      "Ghi chú thời gian đặt hàng",
      beforeQ.lead_time_note,
      afterQ.lead_time_note,
    );
    addField(
      "Thông tin chung",
      "Địa chỉ nhà máy KKVN",
      beforeQ.kkvn_address,
      afterQ.kkvn_address,
    );
    addField(
      "Thông tin chung",
      "Con dấu sử dụng",
      beforeQ.stamp_type,
      afterQ.stamp_type,
      { enumMap: CLIENT_DIFF_ENUM_LABELS.stamp_type },
    );
    addField(
      "Thông tin chung",
      "Người duyệt",
      beforeQ.approver_name,
      afterQ.approver_name,
    );
    addField(
      "Thông tin chung",
      "SĐT Người duyệt",
      beforeQ.approver_phone,
      afterQ.approver_phone,
    );
    addField(
      "Thông tin chung",
      "Người phụ trách (PIC)",
      beforeQ.pic_name,
      afterQ.pic_name,
    );
    addField(
      "Thông tin chung",
      "SĐT Người phụ trách (PIC)",
      beforeQ.pic_phone,
      afterQ.pic_phone,
    );
    addField(
      "Thông tin chung",
      "Tên người ký bản in",
      beforeQ.signer_name,
      afterQ.signer_name,
    );
    addField(
      "Thông tin chung",
      "Ghi chú nội bộ",
      beforeQ.internal_notes,
      afterQ.internal_notes,
    );

    // 2. Khách hàng & Dự án
    addField(
      "Khách hàng & Dự án",
      "Tên công ty Khách hàng",
      beforeQ.customer_name,
      afterQ.customer_name,
    );
    addField(
      "Khách hàng & Dự án",
      "Địa chỉ Khách hàng",
      beforeQ.customer_address,
      afterQ.customer_address,
    );
    addField(
      "Khách hàng & Dự án",
      "SĐT Khách hàng",
      beforeQ.customer_phone,
      afterQ.customer_phone,
    );
    addField(
      "Khách hàng & Dự án",
      "Người liên hệ (KH)",
      beforeQ.customer_contact,
      afterQ.customer_contact,
    );
    addField(
      "Khách hàng & Dự án",
      "Tên Dự án",
      beforeQ.project_name,
      afterQ.project_name,
    );
    addField(
      "Khách hàng & Dự án",
      "Nơi lắp đặt",
      beforeQ.install_location,
      afterQ.install_location,
    );

    // 3. Giá, Phí & Hiển thị
    const bt = beforeQ.terms || {};
    const at = afterQ.terms || {};
    addField(
      "Giá, Phí & Hiển thị",
      "Phương án phí QL/TK",
      beforeQ.mgmt_fee_mode,
      afterQ.mgmt_fee_mode,
      { enumMap: CLIENT_DIFF_ENUM_LABELS.mgmt_fee_mode },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Tỷ lệ phí QL/TK",
      bt.mgmt_fee_percent ?? beforeQ.mgmt_fee_percent ?? 5,
      at.mgmt_fee_percent ?? afterQ.mgmt_fee_percent ?? 5,
      { isNum: true, suffix: "%" },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Tự động tính phí QL/TK",
      bt.auto_calc_mgmt !== false,
      at.auto_calc_mgmt !== false,
      { isBool: true },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Cách hiển thị giá",
      bt.price_display_mode || "itemized",
      at.price_display_mode || "itemized",
      { enumMap: CLIENT_DIFF_ENUM_LABELS.price_display_mode },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Mức thông số kỹ thuật",
      bt.spec_detail_level || "detailed",
      at.spec_detail_level || "detailed",
      { enumMap: CLIENT_DIFF_ENUM_LABELS.spec_detail_level },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Thuế suất VAT",
      beforeQ.vat_percent ?? 0,
      afterQ.vat_percent ?? 0,
      { isNum: true, suffix: "%" },
    );
    addField(
      "Giá, Phí & Hiển thị",
      "Nhãn tổng trước thuế",
      bt.total_label_before_tax || "",
      at.total_label_before_tax || "",
    );

    // 4. Điều kiện thương mại ① → ⑦
    const oldDp = resolveDeliveryPlace(bt);
    const newDp = resolveDeliveryPlace(at);
    const oldDpTxt = oldDp.vi
      ? oldDp.jp && oldDp.jp !== oldDp.vi
        ? `${oldDp.vi} (${oldDp.jp})`
        : oldDp.vi
      : "";
    const newDpTxt = newDp.vi
      ? newDp.jp && newDp.jp !== newDp.vi
        ? `${newDp.vi} (${newDp.jp})`
        : newDp.vi
      : "";
    addField(
      "Điều kiện thương mại",
      "① Thời hạn báo giá",
      bt.validity_days ?? 30,
      at.validity_days ?? 30,
      { isNum: true, suffix: " ngày" },
    );
    addField(
      "Điều kiện thương mại",
      "② Địa điểm giao hàng",
      oldDpTxt,
      newDpTxt,
    );
    addField(
      "Điều kiện thương mại",
      "③ Thời gian giao hàng",
      bt.delivery_days ?? 180,
      at.delivery_days ?? 180,
      { isNum: true, suffix: " ngày" },
    );
    addField(
      "Điều kiện thương mại",
      "④ Thời hạn bảo hành",
      bt.warranty_months ?? 12,
      at.warranty_months ?? 12,
      { isNum: true, suffix: " tháng" },
    );
    addField(
      "Điều kiện thương mại",
      "⑤ Ghi chú phạm vi (LĐ/VC)",
      bt.note_5_vi || "",
      at.note_5_vi || "",
    );
    addField(
      "Điều kiện thương mại",
      "⑤ Tô đỏ ghi chú",
      Boolean(bt.note_5_highlight),
      Boolean(at.note_5_highlight),
      { isBool: true, trueLabel: "Có tô đỏ", falseLabel: "Thường" },
    );
    const oldPay = (Array.isArray(bt.payment_lines) ? bt.payment_lines : [])
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .join("\n");
    const newPay = (Array.isArray(at.payment_lines) ? at.payment_lines : [])
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .join("\n");
    addField(
      "Điều kiện thương mại",
      "⑥ Phương pháp thanh toán",
      oldPay,
      newPay,
    );
    addField(
      "Điều kiện thương mại",
      "⑦ Tên tài khoản NH",
      bt.bank_account_name_vi || "",
      at.bank_account_name_vi || "",
    );
    addField(
      "Điều kiện thương mại",
      "⑦ Số tài khoản NH",
      bt.bank_account_no || "",
      at.bank_account_no || "",
    );
    addField(
      "Điều kiện thương mại",
      "⑦ Ngân hàng",
      bt.bank_name_vi || "",
      at.bank_name_vi || "",
    );

    // 5. Khu vực / Nhóm & Toàn bộ Hạng mục
    const secMap = (secs) => {
      const m = new Map();
      (secs || []).forEach((s, si) => {
        const k = String(s.id || `sec-idx-${si}`);
        m.set(k, {
          sec: s,
          title: String(s.title || s.code || `Nhóm #${si + 1}`).trim(),
        });
      });
      return m;
    };
    const oldSecMap = secMap(beforeQ.sections);
    const newSecMap = secMap(afterQ.sections);
    for (const [sk, ns] of newSecMap.entries()) {
      if (!oldSecMap.has(sk)) {
        entries.push({
          group: "Khu vực / Nhóm",
          field: ns.title,
          type: "added",
          before: "",
          after: `Thêm mới khu vực (${(ns.sec.items || []).length} hạng mục)`,
        });
      } else {
        const os = oldSecMap.get(sk);
        if (os.title !== ns.title)
          entries.push({
            group: "Khu vực / Nhóm",
            field: "Đổi tên khu vực",
            type: "changed",
            before: os.title,
            after: ns.title,
          });
        if (Boolean(os.sec.showSubtotal) !== Boolean(ns.sec.showSubtotal)) {
          entries.push({
            group: `Khu vực · ${ns.title}`,
            field: "Hiện dòng Cộng nhóm",
            type: "changed",
            before: os.sec.showSubtotal ? "Có hiện" : "Ẩn",
            after: ns.sec.showSubtotal ? "Có hiện" : "Ẩn",
          });
        }
        if (
          String(os.sec.subtotalLabel || "").trim() !==
          String(ns.sec.subtotalLabel || "").trim()
        ) {
          entries.push({
            group: `Khu vực · ${ns.title}`,
            field: "Nhãn dòng Cộng nhóm",
            type: "changed",
            before: String(os.sec.subtotalLabel || "").trim() || "(trống)",
            after: String(ns.sec.subtotalLabel || "").trim() || "(trống)",
          });
        }
      }
    }
    for (const [sk, os] of oldSecMap.entries()) {
      if (!newSecMap.has(sk)) {
        entries.push({
          group: "Khu vực / Nhóm",
          field: os.title,
          type: "removed",
          before: `Đã xóa khu vực (${(os.sec.items || []).length} hạng mục)`,
          after: "",
        });
      }
    }

    const fmtSubs = (arr) =>
      (Array.isArray(arr) ? arr : [])
        .map((sl) =>
          [
            String(sl?.text || "").trim(),
            String(sl?.right_text || "").trim(),
            String(sl?.remark || "").trim(),
          ]
            .filter(Boolean)
            .join(" · "),
        )
        .filter(Boolean);
    const flatten = (secs) => {
      const m = new Map();
      (secs || []).forEach((s, si) => {
        const secTitle = String(s.title || s.code || `Nhóm #${si + 1}`).trim();
        (s.items || []).forEach((it, ii) => {
          const k = String(
            it.id || `${si}-${ii}-${it.name_vi || it.name_jp || ""}`,
          );
          const compState =
            it.component_breakdown && typeof it.component_breakdown === "object"
              ? Object.entries(it.component_breakdown)
                  .map(
                    ([ck, cv]) =>
                      `${cv?.shortLabel || ck}:${cv?.included !== false ? "Bật" : "Tắt"}`,
                  )
                  .join(", ")
              : "";
          m.set(k, {
            secTitle,
            stt: String(it.stt ?? "").trim(),
            name_jp: String(it.name_jp || "").trim(),
            name_vi: String(it.name_vi || "").trim(),
            displayName: String(
              it.name_vi || it.name_jp || `Mục #${ii + 1}`,
            ).trim(),
            specs_text: String(it.specs_text || "").trim(),
            unit: String(it.unit || "").trim(),
            qty: Number(it.quantity ?? 1),
            base_price: Math.round(Number(it.base_price || 0)),
            adjustment: Number(it.adjustment ?? 1),
            unit_price: Math.round(Number(it.unit_price || 0)),
            total_price: Math.round(Number(it.total_price || 0)),
            remark: String(it.remark || "").trim(),
            merge_group: String(it.merge_group || "").trim(),
            included: it.included !== false,
            isHeader: it.item_type === "system_header",
            sub_lines: fmtSubs(it.sub_lines),
            comp_state: compState,
          });
        });
      });
      return m;
    };
    const oldMap = flatten(beforeQ.sections);
    const newMap = flatten(afterQ.sections);
    for (const [k, nw] of newMap.entries()) {
      if (!oldMap.has(k)) {
        entries.push({
          group: `Hạng mục · ${nw.secTitle}`,
          field: nw.displayName,
          type: "added",
          before: "",
          after: nw.isHeader
            ? `Tiêu đề hệ [${nw.stt}] ${nw.displayName}`
            : `SL: ${nw.qty} ${nw.unit} · Đơn giá: ${fmtVnd(nw.unit_price)} đ · Thành tiền: ${fmtVnd(nw.total_price)} đ${nw.specs_text ? ` · TS: ${nw.specs_text}` : ""}`,
        });
      } else {
        const od = oldMap.get(k);
        const grp = `Hạng mục · ${nw.secTitle}`;
        const pushSub = (propLabel, b, a) =>
          entries.push({
            group: grp,
            field: `${nw.displayName} → ${propLabel}`,
            type: "changed",
            before: b,
            after: a,
          });
        if (od.secTitle !== nw.secTitle)
          pushSub("Thuộc khu vực", od.secTitle, nw.secTitle);
        if (od.stt !== nw.stt)
          pushSub("STT", od.stt || "(trống)", nw.stt || "(trống)");
        if (od.included !== nw.included)
          pushSub(
            "Trạng thái báo giá",
            od.included ? "Có báo giá" : "Không báo giá",
            nw.included ? "Có báo giá" : "Không báo giá",
          );
        if (od.name_vi !== nw.name_vi)
          pushSub(
            "Tên tiếng Việt",
            od.name_vi || "(trống)",
            nw.name_vi || "(trống)",
          );
        if (od.name_jp !== nw.name_jp)
          pushSub(
            "Tên tiếng Nhật",
            od.name_jp || "(trống)",
            nw.name_jp || "(trống)",
          );
        if (od.specs_text !== nw.specs_text)
          pushSub(
            "Thông số kỹ thuật",
            od.specs_text || "(trống)",
            nw.specs_text || "(trống)",
          );
        if (od.unit !== nw.unit)
          pushSub("Đơn vị", od.unit || "(trống)", nw.unit || "(trống)");
        if (!nw.isHeader) {
          if (od.qty !== nw.qty)
            pushSub("Số lượng", String(od.qty), String(nw.qty));
          if (od.base_price !== nw.base_price)
            pushSub(
              "Giá cơ bản (Base)",
              `${fmtVnd(od.base_price)} đ`,
              `${fmtVnd(nw.base_price)} đ`,
            );
          if (Math.abs(od.adjustment - nw.adjustment) > 0.0001)
            pushSub("Hệ số giá", `×${od.adjustment}`, `×${nw.adjustment}`);
          if (od.unit_price !== nw.unit_price)
            pushSub(
              "Đơn giá",
              `${fmtVnd(od.unit_price)} đ`,
              `${fmtVnd(nw.unit_price)} đ`,
            );
          if (od.total_price !== nw.total_price)
            pushSub(
              "Thành tiền",
              `${fmtVnd(od.total_price)} đ`,
              `${fmtVnd(nw.total_price)} đ`,
            );
        }
        if (od.remark !== nw.remark)
          pushSub(
            "Ghi chú / Xuất xứ",
            od.remark || "(trống)",
            nw.remark || "(trống)",
          );
        if (od.merge_group !== nw.merge_group)
          pushSub(
            "Nhóm gộp",
            od.merge_group || "(không gộp)",
            nw.merge_group || "(không gộp)",
          );
        if (od.comp_state !== nw.comp_state)
          pushSub(
            "Cấu phần gói tháp",
            od.comp_state || "(trống)",
            nw.comp_state || "(trống)",
          );
        if (od.sub_lines.join("\n") !== nw.sub_lines.join("\n")) {
          pushSub(
            "Mô tả chi tiết / Dòng con",
            od.sub_lines.join("\n") || "(trống)",
            nw.sub_lines.join("\n") || "(trống)",
          );
        }
      }
    }
    for (const [k, od] of oldMap.entries()) {
      if (!newMap.has(k)) {
        entries.push({
          group: `Hạng mục · ${od.secTitle}`,
          field: od.displayName,
          type: "removed",
          before: od.isHeader
            ? `Tiêu đề hệ [${od.stt}]`
            : `SL: ${od.qty} ${od.unit} · Thành tiền: ${fmtVnd(od.total_price)} đ`,
          after: "",
        });
      }
    }

    // 6. Tổng hợp tiền
    addField(
      "Tổng hợp giá trị",
      "Tổng trước thuế",
      beforeQ.subtotal_before_tax,
      afterQ.subtotal_before_tax,
      { isMoney: true },
    );
    addField(
      "Tổng hợp giá trị",
      "Thuế VAT",
      beforeQ.vat_amount,
      afterQ.vat_amount,
      { isMoney: true },
    );
    addField(
      "Tổng hợp giá trị",
      "Tổng cộng sau thuế",
      beforeQ.total_after_tax,
      afterQ.total_after_tax,
      { isMoney: true },
    );
    return entries;
  }

  // Bảng so sánh Trước / Sau trực quan, dễ đọc dùng chung cho Lịch sử hồ sơ & Modal xác nhận lưu của Giám đốc
  function renderStructuredDiffTableHtml(changes = [], opts = {}) {
    const list = Array.isArray(changes) ? changes : [];
    if (list.length === 0) {
      return opts.emptyText
        ? `<div class="diff-empty-note">${esc(opts.emptyText)}</div>`
        : "";
    }
    const maxVisible = Number(opts.maxVisible || 6);
    const renderRows = (arr) =>
      arr
        .map((c) => {
          const isAdd = c.type === "added";
          const isRem = c.type === "removed";
          const badgeHtml = isAdd
            ? '<span class="diff-type-badge added">+ Thêm</span>'
            : isRem
              ? '<span class="diff-type-badge removed">− Xóa</span>'
              : '<span class="diff-type-badge changed">Sửa</span>';
          return `
            <tr>
              <td class="diff-col-field">
                <div class="diff-field-title">${badgeHtml} <span>${esc(c.field || "")}</span></div>
                ${c.group ? `<div class="diff-field-group">${esc(c.group)}</div>` : ""}
              </td>
              <td class="diff-col-before">
                ${isAdd ? '<span class="diff-placeholder">— Chưa có</span>' : `<div class="diff-val-before">${esc(c.before || "(trống)")}</div>`}
              </td>
              <td class="diff-col-after">
                ${isRem ? '<span class="diff-placeholder">— Đã xóa</span>' : `<div class="diff-val-after">${esc(c.after || "(trống)")}</div>`}
              </td>
            </tr>
          `;
        })
        .join("");

    const headRows = list.slice(0, maxVisible);
    const tailRows = list.slice(maxVisible);
    return `
      <div class="diff-table-wrap">
        <table class="diff-compare-table">
          <thead>
            <tr>
              <th style="width:34%;">Trường / Hạng mục thay đổi</th>
              <th style="width:33%;">Trước khi sửa</th>
              <th style="width:33%;">Sau khi sửa</th>
            </tr>
          </thead>
          <tbody>${renderRows(headRows)}</tbody>
        </table>
        ${
          tailRows.length > 0
            ? `
          <details class="diff-more-details">
            <summary>▸ Xem thêm ${tailRows.length} thay đổi nữa (Tổng ${list.length} thay đổi)</summary>
            <table class="diff-compare-table diff-compare-table-cont">
              <tbody>${renderRows(tailRows)}</tbody>
            </table>
          </details>
        `
            : ""
        }
      </div>
    `;
  }

  // Hỗ trợ hiển thị gọn đẹp cả nhật ký cũ trước khi có cột changes_json
  function parseLegacyAuditEntry(log) {
    let reason = String(log?.reason || "").trim();
    let changes = Array.isArray(log?.changes) ? log.changes : [];
    let summary = String(log?.details || "").trim();

    if (!reason && summary.includes("| Lý do:")) {
      const mR = summary.match(/\|\s*Lý do:\s*([^|]+)/);
      if (mR) reason = mR[1].trim();
    }
    if (changes.length === 0 && summary.includes("| Thay đổi trước/sau:")) {
      const idx = summary.indexOf("| Thay đổi trước/sau:");
      const rawDiff = summary
        .slice(idx + "| Thay đổi trước/sau:".length)
        .trim();
      summary = summary
        .slice(0, idx)
        .replace(/\|\s*Lý do:[^|]+/, "")
        .trim();
      if (rawDiff && !rawDiff.startsWith("Không thay đổi")) {
        changes = rawDiff.split(/\s*;\s*/).map((seg) => {
          const colonIdx = seg.indexOf(":");
          const arrowIdx = seg.indexOf("→");
          if (colonIdx > 0 && arrowIdx > colonIdx) {
            return {
              group: "Thay đổi trước/sau",
              field: seg.slice(0, colonIdx).trim(),
              type: "changed",
              before: seg
                .slice(colonIdx + 1, arrowIdx)
                .trim()
                .replace(/^"|"$/g, ""),
              after: seg
                .slice(arrowIdx + 1)
                .trim()
                .replace(/^"|"$/g, ""),
            };
          }
          return {
            group: "Chi tiết",
            field: seg,
            type: "changed",
            before: "—",
            after: "—",
          };
        });
      }
    }
    return { summary, reason, changes };
  }

  function getActiveQuoteLockMessage(q) {
    if (!q) return "Chưa có báo giá đang mở.";
    if (Number(q.is_deleted || 0) === 1) {
      const actor = q.deleted_by_name || q.deleted_by || "Quản trị viên";
      const at = q.deleted_at ? formatDateTimeVN(q.deleted_at) : "";
      return `Báo giá ${q.quote_number} đã bị xóa bởi ${actor}${at ? ` lúc ${at}` : ""}. Mọi thao tác chỉnh sửa, lưu, gửi duyệt và In/PDF đều bị chặn.`;
    }
    if (q.status === "cancelled") {
      const actor = q.cancelled_by_name || q.cancelled_by || "Quản trị viên";
      const at = q.cancelled_at ? formatDateTimeVN(q.cancelled_at) : "";
      return `Báo giá ${q.quote_number} đã bị hủy bởi ${actor}${at ? ` lúc ${at}` : ""}${q.cancelled_reason ? ` (Lý do: ${q.cancelled_reason})` : ""}. Mọi thao tác chỉnh sửa và In/PDF đều bị chặn.`;
    }
    if (q.status === "superseded") {
      return `Báo giá ${q.quote_number} đã chuyển sang "Đã thay thế" bởi phiên bản mới hơn và chỉ được phép xem (chỉ đọc).`;
    }
    if (q.status === "pending_approval") {
      return "Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn";
    }
    if (q.status === "approved" || q.status === "sent") {
      return `Báo giá ${q.quote_number} đã được duyệt / gửi KH nên đã khóa chỉnh sửa (kể cả Admin). Hãy tạo Bản Mới (Rev +1) nếu muốn điều chỉnh!`;
    }
    const ppl = resolveQuotePeople(q);
    return `Quyền thao tác thuộc về PIC hiện tại: ${ppl.picName}${ppl.picHandle ? ` (${ppl.picHandle})` : ""}. Người tạo hoặc tài khoản không phải PIC không có quyền chỉnh sửa, lưu hoặc gửi duyệt báo giá này.`;
  }

  function assertCanEditActiveQuote(markDirty = true) {
    const q = state.activeQuote;
    if (!q) return false;
    if (!canUserEditQuote(q)) {
      if (canDirectorTakeoverRejected(q)) {
        toast(
          'Vui lòng bấm "Chuyển PIC sang tôi & Bắt đầu sửa" trước khi chỉnh sửa (Sales cũ sẽ tự động bị khóa).',
        );
      } else {
        toast(getActiveQuoteLockMessage(q));
      }
      return false;
    }
    if (markDirty) {
      state.activeQuoteDirty = true;
    }
    return true;
  }

  function handleQuoteBlockedError(err) {
    const code = err?.data?.code || "";
    const msg =
      err?.data?.error || err?.message || "Thao tác bị từ chối bởi máy chủ.";
    if (
      err?.data?.quote &&
      state.activeQuote &&
      state.activeQuote.id === err.data.quote.id
    ) {
      state.activeQuote = err.data.quote;
      markActiveQuoteClean();
      renderFlow2();
      renderPrintView();
    }
    toast(msg);
    if (
      [
        "QUOTE_DELETED",
        "QUOTE_CANCELLED",
        "QUOTE_SUPERSEDED",
        "QUOTE_LOCKED",
        "QUOTE_PENDING_LOCKED",
        "NOT_QUOTE_PIC",
      ].includes(code)
    ) {
      const titleMap = {
        QUOTE_DELETED: `${iconSvg("alert")} Báo Giá Đã Bị Xóa`,
        QUOTE_CANCELLED: `${iconSvg("alert")} Báo Giá Đã Bị Hủy`,
        QUOTE_SUPERSEDED: `${iconSvg("lock")} Báo Giá Đã Thay Thế`,
        QUOTE_PENDING_LOCKED: `${iconSvg("lock")} Đang Chờ Giám Đốc Duyệt`,
        QUOTE_LOCKED: `${iconSvg("lock")} Báo Giá Đã Khóa Chỉnh Sửa`,
        NOT_QUOTE_PIC: `${iconSvg("lock")} Quyền Thao Tác Thuộc Về PIC Hiện Tại`,
      };
      openConfirmModal({
        title: titleMap[code] || `${iconSvg("alert")} Thao Tác Bị Chặn`,
        okText: "Đã hiểu",
        isDanger: code === "QUOTE_DELETED" || code === "QUOTE_CANCELLED",
        messageHtml: `
          <div style="font-size:14px;font-weight:700;color:var(--red);margin-bottom:8px;">
            ${esc(msg)}
          </div>
          <div style="font-size:13px;color:#334155;line-height:1.55;">
            Hệ thống đã tự động khóa màn hình làm việc hiện tại để đảm bảo dữ liệu nhất quán.
          </div>
        `,
        onConfirm: () => {},
      });
      return true;
    }
    return false;
  }

  function guardQuoteEdit(fn) {
    return function (...args) {
      if (!assertCanEditActiveQuote(true)) return;
      return fn.apply(this, args);
    };
  }

  // Mã 21(5)/(a): Kiểm tra trực tiếp trạng thái sống trên server trước khi thêm/xóa hệ hoặc vật tư
  function guardQuoteEditLive(fn) {
    return function (...args) {
      if (!assertCanEditActiveQuote(true)) return;
      const q = state.activeQuote;
      if (q && q.id && typeof fetch === "function") {
        return api(`/api/quotations/${q.id}/check`)
          .then(() => fn.apply(this, args))
          .catch((err) => {
            if (!handleQuoteBlockedError(err)) {
              toast("Thao tác bị chặn: " + err.message);
            }
          });
      }
      return fn.apply(this, args);
    };
  }

  async function verifyServerExportPermission(q, format = "pdf") {
    const exp = getQuoteExportState(q);
    if (!exp.allowed) {
      toast(exp.reason);
      return false;
    }
    if (q && q.id && typeof fetch === "function") {
      try {
        await api(`/api/quotations/${q.id}/export`, {
          method: "POST",
          body: JSON.stringify({ format }),
        });
      } catch (err) {
        if (!handleQuoteBlockedError(err)) {
          toast(err.message || "Không thể xuất báo giá.");
        }
        return false;
      }
    }
    return true;
  }

  function computeQuotesFingerprint(list = []) {
    return (list || [])
      .map(
        (q) =>
          `${q.id}|${q.status}|${q.is_deleted || 0}|${q.edit_version || 1}|${q.updated_at || ""}|${q.total_after_tax || 0}|${q.approved_by || ""}|${q.approval_type || ""}|${q.director_edit_mode || 0}|${q.pic_username || ""}|${q.pic_name || ""}|${q.cancelled_at || ""}|${q.sent_at || ""}`,
      )
      .join(";");
  }

  function renderRemoteUpdateBanner() {
    const host = document.getElementById("remoteUpdateBannerHost");
    if (!host) return;
    const upd = state.activeQuoteRemoteUpdate;
    const q = state.activeQuote;
    if (!upd || !q || !q.id) {
      host.innerHTML = "";
      return;
    }
    host.innerHTML = `
      <div class="remote-conflict-banner">
        <div>
          <strong>${iconSvg("alert")} Báo giá đã được cập nhật bởi ${esc(upd.updated_by_name || "người dùng khác")}</strong>
          ${upd.updated_at ? ` lúc <strong>${esc(formatDateTimeVN(upd.updated_at))}</strong>` : ""}
          (phiên bản mới <strong>v${Number(upd.edit_version || 1)}</strong>). Vui lòng tải lại để tránh ghi đè dữ liệu!
        </div>
        <button type="button" class="btn btn-sm btn-navy" onclick="App.loadQuotationById(${q.id})">
          ↻ Tải lại bản mới nhất
        </button>
      </div>
    `;
  }

  function handleVersionConflictError(err, quoteId) {
    const msg =
      err?.data?.error ||
      err?.message ||
      "Báo giá đã được cập nhật bởi người dùng khác, vui lòng tải lại";
    const editorName = err?.data?.updated_by_name || "người dùng khác";
    const updatedAt = err?.data?.updated_at
      ? formatDateTimeVN(err.data.updated_at)
      : "";
    state.activeQuoteRemoteUpdate = {
      updated_by_name: editorName,
      updated_at: err?.data?.updated_at || "",
      edit_version: err?.data?.current_version || "",
    };
    renderRemoteUpdateBanner();
    toast(msg);
    openConfirmModal({
      title: `${iconSvg("alert")} Cảnh Báo Xung Đột Phiên Bản`,
      okText: "↻ Tải lại bản mới nhất",
      isDanger: false,
      messageHtml: `
        <div style="font-size:14px;font-weight:700;color:var(--red);margin-bottom:8px;">
          ${esc(msg)}
        </div>
        <div style="font-size:13px;color:#334155;line-height:1.55;">
          Phiên bản bạn đang mở trên màn hình đã cũ hơn dữ liệu mới nhất trên máy chủ
          ${updatedAt ? `(cập nhật bởi <strong>${esc(editorName)}</strong> lúc <strong>${esc(updatedAt)}</strong>)` : ""}.
          <br>Hệ thống đã chặn lưu để tránh ghi đè mất dữ liệu của người khác. Bấm <strong>Tải lại bản mới nhất</strong> để cập nhật màn hình.
        </div>
      `,
      onConfirm: async () => {
        if (quoteId) {
          await loadQuotationById(quoteId);
        }
      },
    });
  }

  // Mã 23: Chỉ Báo giá CHÍNH THỨC ĐÃ DUYỆT mới có nút "Đánh dấu Đã gửi KH"
  function canUserMarkSent(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (isBasicQuote(q)) return false;
    if (q.status !== "approved") return false;
    if (!state.currentUser) return false;
    return (
      isCurrentUserQuotePic(q) ||
      state.currentUser.role === "admin" ||
      state.permissions.canApproveQuote
    );
  }

  // Mã 23 + Quyền theo PIC: Chỉ PIC hiện tại mới có nút "Gửi báo giá" cho Báo giá CĂN BẢN
  function canUserSendBasicQuote(q) {
    if (!q || !isBasicQuote(q)) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (["sent", "cancelled", "superseded"].includes(q.status)) return false;
    if (!state.currentUser) return false;
    if (!q.id) return true;
    return isCurrentUserQuotePic(q);
  }

  // Mã 21(2): Chỉ Báo giá ĐÃ DUYỆT hoặc ĐÃ GỬI mới có nút Hủy (bắt buộc lý do)
  function canUserCancelQuote(q) {
    if (!q || !q.id) return false;
    if (Number(q.is_deleted || 0) === 1) return false;
    if (q.status !== "approved" && q.status !== "sent") return false;
    if (!state.currentUser) return false;
    return (
      isCurrentUserQuotePic(q) ||
      state.currentUser.role === "admin" ||
      state.permissions.canApproveQuote ||
      state.permissions.canDeleteQuote
    );
  }

  function formatDateTimeVN(dtStr) {
    if (!dtStr) return "—";
    const parts = String(dtStr)
      .trim()
      .split(/[\sT]+/);
    const dPart = formatDateDMY(parts[0] || "");
    const tPart = (parts[1] || "").slice(0, 5);
    return tPart ? `${dPart} ${tPart}` : dPart;
  }

  function openConfirmModal({
    title,
    messageHtml,
    okText = "Xác nhận",
    isDanger = false,
    maxWidth = 520,
    hideCancel = false,
    onConfirm,
  }) {
    pendingConfirmAction = onConfirm;
    const boxEl = document.getElementById("confirmModalBox");
    const titleEl = document.getElementById("confirmModalTitle");
    const msgEl = document.getElementById("confirmModalMessage");
    const okBtn = document.getElementById("confirmModalOkBtn");
    const cancelBtn = document.getElementById("confirmModalCancelBtn");
    if (boxEl) {
      boxEl.style.maxWidth =
        typeof maxWidth === "number"
          ? `${maxWidth}px`
          : String(maxWidth || "520px");
    }
    if (cancelBtn) {
      cancelBtn.classList.toggle("hidden", Boolean(hideCancel));
    }
    if (titleEl)
      titleEl.innerHTML = title || `${iconSvg("alert")} Xác Nhận Thao Tác`;
    if (msgEl) msgEl.innerHTML = messageHtml || "";
    if (okBtn) {
      okBtn.innerHTML = okText;
      okBtn.className = isDanger ? "btn btn-danger" : "btn btn-primary";
      if (isDanger) {
        okBtn.style.background = "var(--red)";
        okBtn.style.color = "#fff";
        okBtn.style.borderColor = "var(--red)";
      } else {
        okBtn.style.background = "";
        okBtn.style.color = "";
        okBtn.style.borderColor = "";
      }
    }
    document.getElementById("confirmActionModal")?.classList.remove("hidden");
  }

  function closeConfirmModal() {
    pendingConfirmAction = null;
    document.getElementById("confirmActionModal")?.classList.add("hidden");
  }

  async function executeConfirmedAction() {
    const fn = pendingConfirmAction;
    if (typeof fn !== "function") {
      closeConfirmModal();
      return;
    }
    const res = await fn();
    if (res !== false) {
      // Only close if the same action is still active (avoid closing a nested error modal opened by fn)
      if (pendingConfirmAction === fn) {
        closeConfirmModal();
      }
    }
  }

  function validateDeliveryPlaceBeforeSave(q) {
    const dp = resolveDeliveryPlace(q?.terms);
    if (!dp.validForSave) {
      toast(dp.saveError);
      const targetEl =
        dp.type === "other"
          ? document.getElementById("deliveryPlaceCustomInput")
          : document.getElementById("deliveryPlaceTypeSelect");
      if (targetEl) {
        targetEl.style.borderColor = "var(--red)";
        targetEl.style.background = "#fff5f5";
        if (typeof targetEl.scrollIntoView === "function") {
          targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        targetEl.focus();
      }
      return false;
    }
    if (q) {
      q.terms = q.terms || {};
      q.terms.delivery_place_type = dp.type;
      q.terms.delivery_place_vi = dp.vi;
      q.terms.delivery_place_jp = dp.jp;
    }
    return true;
  }

  // Mã 25 + Quyền theo PIC: Giám đốc nhận PIC & bắt đầu sửa trực tiếp báo giá Cần chỉnh sửa (tự động khóa Sales cũ)
  async function startDirectorTakeoverEdit() {
    const q = state.activeQuote;
    if (!canDirectorTakeoverRejected(q) && !isDirectorEmergencyEdit(q)) {
      toast(
        "Chỉ áp dụng cho Giám đốc xử lý báo giá chính thức đang ở trạng thái Cần chỉnh sửa.",
      );
      return;
    }
    try {
      const res = await api(`/api/quotations/${q.id}/director-takeover`, {
        method: "POST",
        body: JSON.stringify({
          transfer_pic: true,
          edit_version: Number(q.edit_version || 1),
        }),
      });
      state.activeQuote = res.quote;
      markActiveQuoteClean();
      await loadBootstrap();
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();
      toast(
        `Đã chuyển người phụ trách (PIC) sang ${state.currentUser?.full_name}, gắn nhãn "Giám đốc chỉnh sửa và duyệt" và tự động khóa thao tác của Sales cũ!`,
      );
    } catch (err) {
      if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
        handleVersionConflictError(err, q.id);
        return;
      }
      if (handleQuoteBlockedError(err)) return;
      toast("Lỗi: " + err.message);
    }
  }

  // Chuyển quyền phụ trách (PIC) sang Sales khác hoặc Giám đốc (ghi người chuyển, người nhận, thời điểm)
  function openTransferPicModal(id) {
    const target =
      state.quotations.find((q) => q.id === id) ||
      (state.activeQuote?.id === id ? state.activeQuote : null);
    if (!target) return;
    if (!canUserTransferPic(target)) {
      toast(
        "Chỉ Giám đốc / Quản lý / Admin mới có quyền chuyển PIC trên báo giá Đang soạn hoặc Cần chỉnh sửa.",
      );
      return;
    }
    const ppl = resolveQuotePeople(target);
    const curPicUsername = resolveQuotePicUsername(target);
    const candidates = (state.users || []).filter(
      (u) =>
        Number(u.is_active ?? 1) !== 0 &&
        String(u.username || "")
          .trim()
          .toLowerCase() !== curPicUsername,
    );
    if (candidates.length === 0) {
      toast("Không có tài khoản hoạt động nào khác để chuyển PIC.");
      return;
    }

    openConfirmModal({
      title: `⇄ Chuyển Người Phụ Trách (PIC) — ${esc(target.quote_number)}`,
      okText: "⇄ Xác nhận Chuyển PIC",
      isDanger: false,
      maxWidth: 600,
      messageHtml: `
        <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.55;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(target.quote_number)}</strong> ${getQuoteTypeBadgeHtml(target)}</div>
          <div>• Khách hàng: <strong>${esc(target.customer_name)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong>${ppl.creatorHandle ? ` (${esc(ppl.creatorHandle)})` : ""}</div>
          <div>• PIC hiện tại: <strong style="color:#0369a1">${esc(ppl.picName)}</strong>${ppl.picHandle ? ` (${esc(ppl.picHandle)})` : ""}</div>
        </div>
        <div style="font-size:12.5px;color:#334155;margin-bottom:12px;line-height:1.5;">
          Sau khi chuyển, <strong>PIC mới</strong> sẽ được quyền chỉnh sửa, lưu và gửi duyệt. <strong>PIC cũ</strong> và <strong>người tạo</strong> sẽ tự động bị khóa thao tác.
        </div>
        <label class="field" style="margin-bottom:10px;">
          <strong>Chọn Người nhận quyền phụ trách (PIC mới) <span style="color:var(--red)">*</span></strong>
          <select id="transferPicTargetSelect" style="margin-top:4px;">
            ${candidates
              .map((u) => {
                const rLabel =
                  u.role === "admin"
                    ? "Admin / Giám đốc"
                    : u.role === "manager"
                      ? "Quản lý KD"
                      : "Sales";
                return `<option value="${esc(u.username)}">${esc(u.full_name)} (@${esc(u.username)} · ${rLabel})${u.phone ? ` · ${esc(u.phone)}` : ""}</option>`;
              })
              .join("")}
          </select>
        </label>
        <label class="field">
          Lý do chuyển PIC (Tùy chọn)
          <textarea id="transferPicReasonInput" rows="2" placeholder="VD: Sales cũ đi công tác / bàn giao cho Sales mới tiếp tục xử lý và gửi duyệt..." style="width:100%;margin-top:4px;"></textarea>
        </label>
      `,
      onConfirm: async () => {
        const targetUsername = String(
          document.getElementById("transferPicTargetSelect")?.value || "",
        ).trim();
        const reason = String(
          document.getElementById("transferPicReasonInput")?.value || "",
        ).trim();
        if (!targetUsername) {
          toast("Vui lòng chọn người nhận quyền phụ trách (PIC mới).");
          return false;
        }
        try {
          const res = await api(`/api/quotations/${id}/transfer-pic`, {
            method: "POST",
            body: JSON.stringify({
              target_username: targetUsername,
              reason,
              edit_version: Number(target.edit_version || 1),
            }),
          });
          if (state.activeQuote && state.activeQuote.id === id) {
            state.activeQuote = res.quote;
            markActiveQuoteClean();
          }
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã chuyển PIC báo giá ${res.quote.quote_number} sang ${res.quote.pic_name} thành công!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi chuyển PIC: " + err.message);
          return false;
        }
      },
    });
  }

  // Mã 25(3)(4): Modal lưu sửa bắt buộc nhập lý do & hiển thị danh sách thay đổi trước/sau cho Giám đốc
  function openDirectorSaveModal(alsoApprove = false) {
    if (!assertCanEditActiveQuote(false)) return;
    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    if (!validateDeliveryPlaceBeforeSave(q)) return;

    const diffs = buildClientQuotationDiffEntries(state.activeQuoteSnapshot, q);
    const title = alsoApprove
      ? `${iconSvg("checkCircle")} Giám Đốc Chỉnh Sửa và Duyệt Báo Giá`
      : `${iconSvg("save")} Giám Đốc Lưu Chỉnh Sửa`;
    const okText = alsoApprove
      ? `${iconSvg("checkCircle")} Xác nhận Lưu & Phê Duyệt`
      : `${iconSvg("save")} Xác nhận Lưu thay đổi`;

    openConfirmModal({
      title,
      okText,
      isDanger: false,
      maxWidth: 820,
      messageHtml: `
        <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.55;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <strong>Báo giá ${esc(q.quote_number)}</strong>
            <span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span>
          </div>
          <div>• Khách hàng: <strong>${esc(q.customer_name)}</strong> · PIC: <strong>${esc(q.pic_name || "—")}</strong> · Tổng sau thuế: <strong style="color:var(--green)">${fmtVnd(q.total_after_tax)} VND</strong></div>
        </div>
        <div style="margin-bottom:12px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--navy);margin-bottom:6px;">
            Chi tiết thay đổi trước và sau (${diffs.length} thay đổi):
          </div>
          <div style="max-height:240px;overflow-y:auto;">
            ${renderStructuredDiffTableHtml(diffs, {
              maxVisible: 12,
              emptyText:
                "Không có thay đổi trường dữ liệu mới so với bản đã tải.",
            })}
          </div>
        </div>
        <label class="field">
          <strong>Lý do chỉnh sửa trực tiếp <span style="color:var(--red)">*</span></strong>
          <textarea id="directorEditReasonInput" rows="3"
                    placeholder="VD: Sales nghỉ phép, khách cần gửi gấp bản điều chỉnh giá quạt và thời gian giao hàng..."></textarea>
          <div id="directorEditReasonErr" style="display:none;color:var(--red);font-size:12px;font-weight:700;margin-top:4px;">
            Vui lòng nhập lý do chỉnh sửa trước khi lưu!
          </div>
        </label>
      `,
      onConfirm: async () => {
        const inp = document.getElementById("directorEditReasonInput");
        const errEl = document.getElementById("directorEditReasonErr");
        const reason = String(inp?.value || "").trim();
        if (!reason) {
          if (errEl) errEl.style.display = "block";
          if (inp) {
            inp.style.borderColor = "var(--red)";
            inp.focus();
          }
          toast("Bắt buộc nhập lý do chỉnh sửa trước khi lưu!");
          return false;
        }
        try {
          const payload = {
            ...q,
            edit_reason: reason,
            edit_version: Number(q.edit_version || 1),
            expected_updated_at: q.updated_at || "",
          };
          if (alsoApprove) {
            payload.status = "approved";
          }
          const saved = await api(`/api/quotations/${q.id}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          });
          state.activeQuote = saved;
          markActiveQuoteClean();
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            alsoApprove
              ? `Đã lưu chỉnh sửa và phê duyệt báo giá ${saved.quote_number} (Giám đốc chỉnh sửa và duyệt)!`
              : `Đã lưu chỉnh sửa báo giá ${saved.quote_number} kèm lý do & danh sách thay đổi trước/sau!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, q.id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi lưu báo giá: " + err.message);
          return false;
        }
      },
    });
    setTimeout(
      () => document.getElementById("directorEditReasonInput")?.focus(),
      40,
    );
  }

  function directorSaveAndApproveQuotation() {
    const q = state.activeQuote;
    if (!isDirectorEmergencyEdit(q)) {
      toast(
        "Thao tác này chỉ áp dụng khi Giám đốc xử lý báo giá chính thức ở trạng thái Cần chỉnh sửa.",
      );
      return;
    }
    if (!validateDeliveryPlaceBeforeSave(q)) return;
    recalcActiveQuoteTotals();
    const liveDiffs = buildClientQuotationDiffEntries(
      state.activeQuoteSnapshot,
      q,
    );
    // Nếu Giám đốc chưa lưu sửa với lý do hoặc đang có bất kỳ chỉnh sửa nào chưa lưu -> bắt buộc nhập lý do & xem bảng trước/sau
    if (
      state.activeQuoteDirty ||
      liveDiffs.length > 0 ||
      Number(q.director_edit_mode || 0) !== 1
    ) {
      openDirectorSaveModal(true);
      return;
    }
    // Đã lưu chỉnh sửa có lý do rồi -> có thể phê duyệt ngay
    changeQuoteStatus(q.id, "approved");
  }

  async function saveActiveQuotation() {
    if (!assertCanEditActiveQuote(false)) return;
    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    if (!validateDeliveryPlaceBeforeSave(q)) return;

    // Mã 25(4): Giám đốc sửa trực tiếp báo giá Cần chỉnh sửa của Sales -> bắt buộc nhập lý do + xem thay đổi trước/sau
    if (isDirectorEmergencyEdit(q)) {
      openDirectorSaveModal(false);
      return;
    }

    try {
      let saved;
      if (q.id) {
        saved = await api(`/api/quotations/${q.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ...q,
            edit_version: Number(q.edit_version || 1),
            expected_updated_at: q.updated_at || "",
          }),
        });
      } else {
        saved = await api("/api/quotations", {
          method: "POST",
          body: JSON.stringify(q),
        });
      }
      state.activeQuote = saved;
      markActiveQuoteClean();
      await loadBootstrap();
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderFlow2();
      toast(`Đã lưu báo giá ${saved.quote_number} thành công!`);
    } catch (err) {
      if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
        handleVersionConflictError(err, q.id);
        return;
      }
      if (handleQuoteBlockedError(err)) return;
      toast("Lỗi lưu báo giá: " + err.message);
    }
  }

  function saveAndSubmitForApproval() {
    if (!assertCanEditActiveQuote(false)) return;
    if (isBasicQuote(state.activeQuote)) {
      toast(
        'Báo giá căn bản không cần quy trình phê duyệt. Vui lòng dùng nút "Gửi báo giá".',
      );
      return;
    }
    if (state.permissions.canApproveQuote) {
      toast(
        "Vai trò Quản lý / Giám đốc có quyền tự phê duyệt trực tiếp báo giá chính thức.",
      );
      return;
    }
    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    if (!validateDeliveryPlaceBeforeSave(q)) return;
    const ppl = resolveQuotePeople(q);
    openConfirmModal({
      title: `${iconSvg("send")} Xác Nhận Lưu & Gửi Duyệt Báo Giá`,
      okText: `${iconSvg("send")} Xác nhận Gửi duyệt`,
      isDanger: false,
      messageHtml: `
        Bạn có chắc chắn muốn <strong>Lưu và Gửi duyệt</strong> hồ sơ báo giá chính thức này lên Giám đốc / Người duyệt không?
        <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-top:10px;font-size:13px;line-height:1.5;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(q.quote_number)}</strong></div>
          <div>• Khách hàng: <strong>${esc(q.customer_name)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong>${ppl.creatorHandle && !ppl.creatorName.startsWith("@") ? ` (${esc(ppl.creatorHandle)})` : ""}</div>
          <div>• Người đảm trách (PIC): <strong style="color:var(--navy)">${esc(ppl.picName)}</strong></div>
          <div>• Người duyệt trên báo giá: <strong>${esc(ppl.approverName)}</strong></div>
          <div>• Tổng cộng sau thuế: <strong style="color:var(--green)">${fmtVnd(q.total_after_tax)} VND</strong></div>
        </div>
      `,
      onConfirm: async () => {
        try {
          let saved;
          if (q.id) {
            saved = await api(`/api/quotations/${q.id}`, {
              method: "PUT",
              body: JSON.stringify({
                ...q,
                status: "pending_approval",
                edit_version: Number(q.edit_version || 1),
                expected_updated_at: q.updated_at || "",
              }),
            });
          } else {
            saved = await api("/api/quotations", {
              method: "POST",
              body: JSON.stringify({ ...q, status: "pending_approval" }),
            });
          }
          state.activeQuote = saved;
          markActiveQuoteClean();
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã lưu và gửi duyệt báo giá ${saved.quote_number} thành công!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, q.id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi gửi duyệt: " + err.message);
        }
      },
    });
  }

  function saveAndSelfApproveQuotation() {
    if (!assertCanEditActiveQuote(false)) return;
    if (isBasicQuote(state.activeQuote)) {
      toast(
        'Báo giá căn bản không cần phê duyệt. Vui lòng dùng nút "Gửi báo giá".',
      );
      return;
    }
    if (!state.permissions.canApproveQuote) {
      toast("Tài khoản Sales không có quyền tự phê duyệt báo giá.");
      return;
    }
    if (state.activeQuote?.id && !isCurrentUserQuotePic(state.activeQuote)) {
      const picInfo = resolveQuotePeople(state.activeQuote);
      toast(
        `Chỉ PIC hiện tại (${picInfo.picName}${picInfo.picHandle ? ` ${picInfo.picHandle}` : ""}) mới có quyền tự phê duyệt báo giá chưa gửi duyệt.`,
      );
      return;
    }
    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    if (!validateDeliveryPlaceBeforeSave(q)) return;
    const ppl = resolveQuotePeople(q);
    openConfirmModal({
      title: `${iconSvg("checkCircle")} Xác Nhận Lưu & Tự Phê Duyệt Báo Giá`,
      okText: `${iconSvg("checkCircle")} Xác nhận Tự Phê Duyệt`,
      isDanger: false,
      messageHtml: `
        Bạn có chắc chắn muốn <strong>Lưu và Tự Phê Duyệt chính thức</strong> báo giá này không?
        <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:10px 12px;margin-top:10px;font-size:13px;line-height:1.55;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(q.quote_number)}</strong></div>
          <div>• Khách hàng: <strong>${esc(q.customer_name)}</strong></div>
          <div>• Người phê duyệt: <strong style="color:#0369a1">${esc(state.currentUser?.full_name || ppl.approverName)} (Giám đốc tự duyệt)</strong></div>
          <div>• Tổng cộng sau thuế: <strong style="color:var(--green)">${fmtVnd(q.total_after_tax)} VND</strong></div>
        </div>
      `,
      onConfirm: async () => {
        try {
          let saved;
          if (q.id) {
            saved = await api(`/api/quotations/${q.id}`, {
              method: "PUT",
              body: JSON.stringify({
                ...q,
                status: "approved",
                edit_version: Number(q.edit_version || 1),
                expected_updated_at: q.updated_at || "",
              }),
            });
          } else {
            saved = await api("/api/quotations", {
              method: "POST",
              body: JSON.stringify({ ...q, status: "approved" }),
            });
          }
          state.activeQuote = saved;
          markActiveQuoteClean();
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã tự phê duyệt chính thức báo giá ${saved.quote_number} (Giám đốc tự duyệt)!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, q.id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi phê duyệt: " + err.message);
        }
      },
    });
  }

  async function loadQuotationById(id) {
    if (!id) return;
    try {
      const data = await api(`/api/quotations/${id}`);
      state.activeQuote = data;
      state.revisionsList = data.revisions || [];
      markActiveQuoteClean();
      state.quickAddTargetSecIdx = 0;
      state.selectedGroupItemKeys = [];
      updateActiveQuoteBadge();
      renderFlow2();
      renderPrintView();
      toast(`Đã mở báo giá ${data.quote_number}`);
    } catch (err) {
      toast("Không thể mở báo giá: " + err.message);
    }
  }

  async function createNewRevision(id) {
    try {
      const created = await api(`/api/quotations/${id}/revision`, {
        method: "POST",
      });
      state.activeQuote = created;
      markActiveQuoteClean();
      await loadBootstrap();
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();
      toast(
        `Đã tạo phiên bản mới ${created.quote_number} (Bản cũ chuyển sang "Đã thay thế" và chỉ đọc).`,
      );
    } catch (err) {
      if (handleQuoteBlockedError(err)) return;
      toast("Lỗi tạo phiên bản mới: " + err.message);
    }
  }

  // Mã 23: Đánh dấu Đã gửi KH cho Báo giá chính thức đã duyệt (ghi Ngày gửi & Cách gửi)
  function openMarkSentModal(id) {
    const target =
      state.quotations.find((q) => q.id === id) ||
      (state.activeQuote?.id === id ? state.activeQuote : null);
    if (!target) return;
    if (!canUserMarkSent(target)) {
      toast("Chỉ Báo giá chính thức Đã duyệt mới có thể đánh dấu Đã gửi KH.");
      return;
    }
    const ppl = resolveQuotePeople(target);
    const todayIso = new Date(Date.now() + 7 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);

    openConfirmModal({
      title: `${iconSvg("mail")} Đánh Dấu Đã Gửi Khách Hàng (Báo Giá Chính Thức)`,
      okText: `${iconSvg("mail")} Xác nhận Đã gửi KH`,
      isDanger: false,
      maxWidth: 560,
      messageHtml: `
        <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.5;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(target.quote_number)}</strong> ${getQuoteTypeBadgeHtml(target)}</div>
          <div>• Khách hàng: <strong>${esc(target.customer_name)}</strong></div>
          <div>• PIC: <strong style="color:var(--navy)">${esc(ppl.picName)}</strong> · Đã duyệt bởi: <strong>${esc(ppl.approvedBy || ppl.approverName)}</strong></div>
          <div>• Tổng cộng sau thuế: <strong style="color:var(--green)">${fmtVnd(target.total_after_tax)} VND</strong></div>
        </div>
        <div class="grid-2" style="gap:10px;">
          <label class="field">
            Ngày gửi khách hàng <span style="color:var(--red)">*</span>
            <input type="date" id="markSentDateInput" value="${todayIso}">
          </label>
          <label class="field">
            Cách gửi <span style="color:var(--red)">*</span>
            <select id="markSentMethodSelect">
              <option value="Email">Email</option>
              <option value="Zalo">Zalo</option>
              <option value="Giấy">Giấy (Bản cứng)</option>
            </select>
          </label>
        </div>
      `,
      onConfirm: async () => {
        const sentDate =
          document.getElementById("markSentDateInput")?.value?.trim() ||
          todayIso;
        const sentMethod =
          document.getElementById("markSentMethodSelect")?.value?.trim() ||
          "Email";
        try {
          const updated = await api(`/api/quotations/${id}/status`, {
            method: "POST",
            body: JSON.stringify({
              status: "sent",
              sent_date: sentDate,
              sent_method: sentMethod,
              edit_version: Number(target.edit_version || 1),
            }),
          });
          if (state.activeQuote && state.activeQuote.id === updated.id) {
            state.activeQuote = updated;
            markActiveQuoteClean();
          }
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã ghi nhận Đã gửi KH (${sentMethod} - ${formatDateDMY(sentDate)}) cho ${updated.quote_number}!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi: " + err.message);
        }
      },
    });
  }

  // Mã 23: Gửi Báo giá căn bản (Lưu nếu cần -> xuất PDF mộc nhỏ/chữ ký người lập/không watermark -> Đã gửi -> thông báo Giám đốc)
  async function sendBasicQuote(btnEl = null) {
    let q = state.activeQuote;
    if (!q || !isBasicQuote(q)) {
      toast('Nút "Gửi báo giá" chỉ áp dụng cho Báo giá căn bản.');
      return;
    }
    if (!canUserSendBasicQuote(q)) {
      toast(getActiveQuoteLockMessage(q));
      return;
    }
    if (!validateDeliveryPlaceBeforeSave(q)) return;
    const dpSend = resolveDeliveryPlace(q.terms);
    if (!dpSend.validForExport) {
      toast(dpSend.exportError);
      return;
    }

    const origHtml = btnEl ? btnEl.innerHTML : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = `${iconSvg("clock")} Đang xuất & gửi...`;
    }
    try {
      recalcActiveQuoteTotals();
      // Auto-save first if unsaved or has unsaved changes
      if (!q.id) {
        q = await api("/api/quotations", {
          method: "POST",
          body: JSON.stringify(q),
        });
        state.activeQuote = q;
        markActiveQuoteClean();
      } else if (state.activeQuoteDirty && canUserEditQuote(q)) {
        q = await api(`/api/quotations/${q.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ...q,
            edit_version: Number(q.edit_version || 1),
            expected_updated_at: q.updated_at || "",
          }),
        });
        state.activeQuote = q;
        markActiveQuoteClean();
      }

      const res = await api(`/api/quotations/${q.id}/send-basic`, {
        method: "POST",
        body: JSON.stringify({ sent_method: "Xuất PDF gửi KH" }),
      });
      state.activeQuote = res.quote;
      markActiveQuoteClean();
      await loadBootstrap();
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();

      // Render fresh print sheet (small stamp, creator signature, NO watermark) & download PDF
      renderPrintView();
      await exportActiveQuoteToPdf(null, { skipServerCheck: true });
      toast(
        `Đã xuất PDF, chuyển trạng thái "Đã gửi" và thông báo Giám đốc cho ${res.quote.quote_number}!`,
      );
    } catch (err) {
      if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
        handleVersionConflictError(err, q?.id);
        return;
      }
      if (handleQuoteBlockedError(err)) return;
      toast("Lỗi gửi báo giá căn bản: " + err.message);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origHtml || `${iconSvg("send")} Gửi báo giá`;
      }
    }
  }

  async function sendBasicQuoteById(id) {
    await loadQuotationById(id);
    await sendBasicQuote(null);
  }

  // Mã 21(2)(6): Hủy báo giá đã duyệt / đã gửi (bắt buộc lý do, lưu lịch sử, giữ trong danh sách nhãn "Đã hủy", thông báo PIC)
  function openCancelQuoteModal(id) {
    const target =
      state.quotations.find((q) => q.id === id) ||
      (state.activeQuote?.id === id ? state.activeQuote : null);
    if (!target) return;
    if (target.status !== "approved" && target.status !== "sent") {
      toast("Chỉ báo giá Đã duyệt hoặc Đã gửi mới dùng chức năng Hủy.");
      return;
    }
    const ppl = resolveQuotePeople(target);
    openConfirmModal({
      title: `${iconSvg("alert")} Hủy Hiệu Lực Báo Giá — ${esc(target.quote_number)}`,
      okText: `${iconSvg("x")} Xác nhận Hủy báo giá`,
      isDanger: true,
      maxWidth: 580,
      messageHtml: `
        <div>Thao tác <strong>HỦY</strong> sẽ rút báo giá khỏi hiệu lực và gửi thông báo cho nhân viên phụ trách (PIC).</div>
        <div style="background:#fff5f5;border:1px solid #fecaca;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:13px;line-height:1.5;">
          <div>• Số báo giá: <strong style="color:var(--red)">${esc(target.quote_number)}</strong> ${getQuoteTypeBadgeHtml(target)}</div>
          <div>• Khách hàng: <strong>${esc(target.customer_name)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong> · PIC: <strong>${esc(ppl.picName)}</strong></div>
          <div>• Tổng cộng sau thuế: <strong>${fmtVnd(target.total_after_tax)} VND</strong></div>
        </div>
        <label class="field">
           <div style="display:flex;align-items:center;gap:4px;">
              <span>Lý do hủy báo giá</span>
              <span style="color:var(--red);font-weight:700;">(Bắt buộc) *</span>
            </div>
          <textarea id="cancelQuoteReasonInput" rows="3" placeholder="VD: Khách hàng đổi yêu cầu lưu lượng / Hủy dự án / Lập sai đơn giá cần phát hành bản mới..." style="width:100%;margin-top:4px;"></textarea>
          <div id="cancelQuoteReasonErr" style="color:var(--red);font-size:12px;font-weight:700;margin-top:4px;display:none;">Vui lòng nhập lý do hủy báo giá trước khi xác nhận.</div>
        </label>
      `,
      onConfirm: async () => {
        const inp = document.getElementById("cancelQuoteReasonInput");
        const errEl = document.getElementById("cancelQuoteReasonErr");
        const reason = String(inp?.value || "").trim();
        if (!reason) {
          if (errEl) errEl.style.display = "block";
          inp?.focus();
          toast("Vui lòng nhập lý do hủy báo giá (bắt buộc).");
          return false;
        }
        try {
          const res = await api(`/api/quotations/${id}/cancel`, {
            method: "POST",
            body: JSON.stringify({ reason }),
          });
          if (state.activeQuote && state.activeQuote.id === id) {
            state.activeQuote = res.quote;
            markActiveQuoteClean();
          }
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã hủy báo giá ${target.quote_number} và gửi thông báo cho nhân viên phụ trách.`,
          );
        } catch (err) {
          toast("Lỗi hủy báo giá: " + err.message);
        }
      },
    });
  }

  // Mã 24: Rút báo giá từ Chờ duyệt về Đang soạn (ghi lịch sử & thông báo Giám đốc)
  function withdrawQuoteFromApproval(id) {
    const target =
      state.quotations.find((q) => q.id === id) ||
      (state.activeQuote?.id === id ? state.activeQuote : null);
    if (!target) return;
    if (!canUserWithdrawQuote(target)) {
      toast(
        "Chỉ PIC hiện tại đã gửi duyệt mới có thể Rút về Đang soạn. Giám đốc / Admin vui lòng dùng Phê duyệt hoặc Yêu cầu sửa.",
      );
      return;
    }
    const ppl = resolveQuotePeople(target);
    openConfirmModal({
      title: `${iconSvg("alert")} Rút Báo Giá Về Đang Soạn — ${esc(target.quote_number)}`,
      okText: "↺ Xác nhận Rút về Đang soạn",
      isDanger: false,
      maxWidth: 560,
      messageHtml: `
        <div>Bạn có chắc chắn muốn <strong>Rút báo giá từ Chờ duyệt về Đang soạn</strong> để chỉnh sửa lại nội dung không?</div>
        <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:13px;line-height:1.55;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(target.quote_number)}</strong></div>
          <div>• Khách hàng: <strong>${esc(target.customer_name)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong> · PIC: <strong>${esc(ppl.picName)}</strong></div>
          <div>• Tổng cộng sau thuế: <strong style="color:var(--green)">${fmtVnd(target.total_after_tax)} VND</strong></div>
        </div>
        <div style="font-size:12.5px;color:#475569;">Hệ thống sẽ <strong>ghi lịch sử</strong> và <strong>gửi thông báo cho Giám đốc</strong> biết báo giá đã được rút về Đang soạn. Sau khi chỉnh sửa xong, bạn có thể bấm <strong>Gửi Duyệt</strong> lại.</div>
      `,
      onConfirm: async () => {
        try {
          const res = await api(`/api/quotations/${id}/withdraw`, {
            method: "POST",
            body: JSON.stringify({
              edit_version: Number(target.edit_version || 1),
            }),
          });
          if (state.activeQuote && state.activeQuote.id === id) {
            state.activeQuote = res.quote;
            markActiveQuoteClean();
          }
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            `Đã rút báo giá ${target.quote_number} về Đang soạn và thông báo cho Giám đốc!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi rút báo giá: " + err.message);
        }
      },
    });
  }

  // Mã 21(3): Khôi phục báo giá đã xóa mềm từ Thùng rác
  async function restoreQuote(id) {
    try {
      const res = await api(`/api/quotations/${id}/restore`, {
        method: "POST",
      });
      if (state.activeQuote && state.activeQuote.id === id) {
        state.activeQuote = res.quote;
        markActiveQuoteClean();
      }
      await loadBootstrap();
      state.lastQuotesFingerprint = computeQuotesFingerprint(state.quotations);
      renderAll();
      toast(
        `Đã khôi phục báo giá ${res.quote?.quote_number || `#${id}`} thành công!`,
      );
    } catch (err) {
      toast("Lỗi khôi phục báo giá: " + err.message);
    }
  }

  function changeQuoteStatus(id, status) {
    if (status === "sent") {
      openMarkSentModal(id);
      return;
    }
    const target =
      state.quotations.find((q) => q.id === id) || state.activeQuote;
    const qNum = target ? target.quote_number : `#${id}`;
    if ((status === "pending_approval" || status === "approved") && target) {
      const dpStatus = resolveDeliveryPlace(target.terms);
      if (!dpStatus.validForSave) {
        toast(`Báo giá ${qNum}: ${dpStatus.saveError}`);
        return;
      }
    }
    const cName = target ? target.customer_name : "";
    const totalStr = target ? fmtVnd(target.total_after_tax) + " VND" : "";
    const ppl = resolveQuotePeople(target);

    const isApprove = status === "approved";
    const isReject = status === "rejected";
    const isDirectorEditedApprove =
      isApprove &&
      target &&
      !isBasicQuote(target) &&
      (Number(target.director_edit_mode || 0) === 1 ||
        (target.status === "rejected" &&
          isCurrentUserQuotePic(target) &&
          String(target.created_by || "").toLowerCase() !==
            String(state.currentUser?.username || "").toLowerCase()));
    const isSelfApprove =
      isApprove &&
      !isDirectorEditedApprove &&
      target &&
      isCurrentUserQuotePic(target) &&
      target.status !== "pending_approval";

    const title = isApprove
      ? isDirectorEditedApprove
        ? `${iconSvg("checkCircle")} Xác Nhận Giám Đốc Chỉnh Sửa và Duyệt`
        : isSelfApprove
          ? `${iconSvg("checkCircle")} Xác Nhận Tự Phê Duyệt Báo Giá`
          : `${iconSvg("checkCircle")} Xác Nhận Phê Duyệt Báo Giá`
      : isReject
        ? `${iconSvg("alert")} Xác Nhận Yêu Cầu Chỉnh Sửa`
        : `${iconSvg("send")} Xác Nhận Gửi Duyệt Báo Giá`;
    const actionLabel = isApprove
      ? isDirectorEditedApprove
        ? "GIÁM ĐỐC CHỈNH SỬA VÀ DUYỆT"
        : isSelfApprove
          ? "TỰ PHÊ DUYỆT (Giám đốc tự duyệt)"
          : "PHÊ DUYỆT"
      : isReject
        ? "YÊU CẦU CHỈNH SỬA"
        : "GỬI DUYỆT LÊN GIÁM ĐỐC";
    const okText = isApprove
      ? isDirectorEditedApprove
        ? `${iconSvg("checkCircle")} Xác nhận Chỉnh sửa & Duyệt`
        : isSelfApprove
          ? `${iconSvg("checkCircle")} Xác nhận Tự Phê Duyệt`
          : `${iconSvg("checkCircle")} Xác nhận Phê duyệt`
      : isReject
        ? `${iconSvg("x")} Xác nhận Yêu cầu sửa`
        : `${iconSvg("send")} Xác nhận Gửi duyệt`;

    openConfirmModal({
      title,
      okText,
      isDanger: isReject,
      messageHtml: `
        Bạn có chắc chắn muốn <strong>${actionLabel}</strong> đối với hồ sơ báo giá này không?
        <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-top:10px;font-size:13px;line-height:1.5;">
          <div>• Số báo giá: <strong style="color:var(--navy)">${esc(qNum)}</strong></div>
          <div>• Khách hàng: <strong>${esc(cName)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong>${ppl.creatorHandle && !ppl.creatorName.startsWith("@") ? ` (${esc(ppl.creatorHandle)})` : ""}</div>
          <div>• Người đảm trách (PIC): <strong style="color:var(--navy)">${esc(ppl.picName)}</strong></div>
          <div>• Người duyệt: <strong>${esc(isApprove ? state.currentUser?.full_name || ppl.approverName : ppl.approverName)}</strong>${isDirectorEditedApprove ? ' <span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span>' : isSelfApprove ? ' <span class="self-approved-badge">Giám đốc tự duyệt</span>' : ""}</div>
          <div>• Tổng cộng sau thuế: <strong style="color:var(--green)">${esc(totalStr)}</strong></div>
        </div>
      `,
      onConfirm: async () => {
        try {
          const payload = { status };
          if (target && target.edit_version !== undefined) {
            payload.edit_version = Number(target.edit_version || 1);
          }
          const updated = await api(`/api/quotations/${id}/status`, {
            method: "POST",
            body: JSON.stringify(payload),
          });
          if (state.activeQuote && state.activeQuote.id === updated.id) {
            state.activeQuote = updated;
            markActiveQuoteClean();
          }
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          toast(
            isSelfApprove
              ? `Đã tự phê duyệt báo giá ${updated.quote_number} (Giám đốc tự duyệt)!`
              : `Đã cập nhật trạng thái báo giá ${updated.quote_number} thành công!`,
          );
        } catch (err) {
          if (err.status === 409 && err.data?.code === "VERSION_CONFLICT") {
            handleVersionConflictError(err, id);
            return;
          }
          if (handleQuoteBlockedError(err)) return;
          toast("Lỗi: " + err.message);
        }
      },
    });
  }

  async function openQuoteHistoryModal(id) {
    if (!id) return;
    try {
      const data = await api(`/api/quotations/${id}`);
      const logs = data.audit_history || [];
      const ppl = resolveQuotePeople(data);
      const actionLabels = {
        CREATE_QUOTE: "Tạo báo giá",
        UPDATE_QUOTE: "Cập nhật",
        SUBMIT_APPROVAL: "Gửi duyệt",
        WITHDRAW_APPROVAL: "Rút về Đang soạn",
        APPROVE_QUOTE: "Phê duyệt",
        SELF_APPROVE_QUOTE: "Giám đốc tự duyệt",
        DIRECTOR_TAKEOVER_EDIT: "Giám đốc chỉnh sửa và duyệt",
        DIRECTOR_EDIT_QUOTE: "Giám đốc chỉnh sửa và duyệt",
        DIRECTOR_EDIT_APPROVE_QUOTE: "Giám đốc chỉnh sửa và duyệt",
        TRANSFER_PIC: "Chuyển PIC",
        DELIVERY_PLACE_CUSTOM: "Địa điểm giao hàng (Khác)",
        REJECT_QUOTE: "Yêu cầu sửa",
        NEW_REVISION: "Tạo Revision",
        STATUS_CHANGE: "Đổi trạng thái",
        SOFT_DELETE_QUOTE: "Xóa mềm",
        RESTORE_QUOTE: "Khôi phục",
        CANCEL_QUOTE: "Hủy báo giá",
        EXPORT_QUOTE: "Xuất file",
        SEND_BASIC_QUOTE: "Gửi BG căn bản",
        MARK_SENT_QUOTE: "Đánh dấu Đã gửi KH",
      };
      const approvalSummary = isBasicQuote(data)
        ? '<span class="quote-type-badge basic">Báo giá căn bản (Không cần duyệt)</span>'
        : data.status === "approved" ||
            data.status === "sent" ||
            (data.status === "cancelled" && data.approved_by)
          ? data.approval_type === "director_edited_approved" ||
            Number(data.director_edit_mode || 0) === 1
            ? `<span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span> <strong>${esc(ppl.approvedBy || "—")}</strong>${ppl.approvedAt ? ` (${esc(formatDateTimeVN(ppl.approvedAt))})` : ""}`
            : data.approval_type === "self_approved"
              ? `<span class="self-approved-badge">Giám đốc tự duyệt</span> <strong>${esc(ppl.approvedBy || "—")}</strong>${ppl.approvedAt ? ` (${esc(formatDateTimeVN(ppl.approvedAt))})` : ""}`
              : `<strong>${esc(ppl.approvedBy || "—")}</strong>${ppl.approvedAt ? ` (${esc(formatDateTimeVN(ppl.approvedAt))})` : ""}`
          : Number(data.director_edit_mode || 0) === 1
            ? `<span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span> <span style="color:var(--muted);">(Đang xử lý gấp)</span>`
            : '<span style="color:var(--muted);">Chưa phê duyệt</span>';

      openConfirmModal({
        title: `${iconSvg("clock")} Lịch Sử Hồ Sơ & Phê Duyệt — ${esc(data.quote_number)}`,
        okText: "Đóng",
        isDanger: false,
        maxWidth: 1080,
        hideCancel: true,
        messageHtml: `
          <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:12px;font-size:13px;line-height:1.6;">
            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:4px 20px;">
              <div>• Loại: ${getQuoteTypeBadgeHtml(data)} · Trạng thái: <strong>${esc(Number(data.is_deleted || 0) === 1 ? "Đã xóa mềm (Thùng rác)" : QUOTE_STATUS_LABELS[data.status] || data.status)}</strong> (<strong>v${Number(data.edit_version || 1)}</strong>)</div>
              <div>• Khách hàng: <strong>${esc(data.customer_name)}</strong></div>
              <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong> · PIC: <strong>${esc(ppl.picName)}</strong></div>
              <div>• Phê duyệt: ${approvalSummary}</div>
              ${data.sent_date || data.sent_method ? `<div style="grid-column:1 / -1;">• Gửi khách hàng: <strong style="color:#1d4ed8;">${esc(data.sent_method || "Đã gửi")}</strong>${data.sent_date ? ` · Ngày gửi: <strong>${esc(formatDateDMY(data.sent_date))}</strong>` : ""}${data.sent_by ? ` · Người gửi: <strong>${esc(data.sent_by)}</strong>` : ""}</div>` : ""}
              ${data.status === "cancelled" ? `<div style="grid-column:1 / -1;color:#b91c1c;">• <strong>Đã hủy</strong> bởi <strong>${esc(data.cancelled_by_name || data.cancelled_by || "—")}</strong>${data.cancelled_at ? ` lúc <strong>${esc(formatDateTimeVN(data.cancelled_at))}</strong>` : ""}${data.cancelled_reason ? ` — Lý do: <strong>${esc(data.cancelled_reason)}</strong>` : ""}</div>` : ""}
              ${Number(data.is_deleted || 0) === 1 ? `<div style="grid-column:1 / -1;color:#b91c1c;">• <strong>Đã xóa mềm</strong> bởi <strong>${esc(data.deleted_by_name || data.deleted_by || "—")}</strong>${data.deleted_at ? ` lúc <strong>${esc(formatDateTimeVN(data.deleted_at))}</strong>` : ""}</div>` : ""}
            </div>
          </div>
          <div class="history-timeline-wrap">
            ${
              logs.length > 0
                ? logs
                    .map((l) => {
                      const parsed = parseLegacyAuditEntry(l);
                      const isDirAction =
                        l.action === "DIRECTOR_TAKEOVER_EDIT" ||
                        l.action === "DIRECTOR_EDIT_QUOTE" ||
                        l.action === "DIRECTOR_EDIT_APPROVE_QUOTE";
                      const isTransferPicAction = l.action === "TRANSFER_PIC";
                      const badgeCls = isDirAction
                        ? "director-edited-badge"
                        : isTransferPicAction
                          ? "transfer-pic-badge"
                          : l.action === "SELF_APPROVE_QUOTE"
                            ? "self-approved-badge"
                            : l.action === "CANCEL_QUOTE" ||
                                l.action === "SOFT_DELETE_QUOTE"
                              ? "status-pill status-cancelled"
                              : "tag-included";
                      return `
                        <div class="history-entry-card ${isDirAction ? "is-director" : isTransferPicAction ? "is-transfer" : ""}">
                          <div class="history-entry-head">
                            <div class="history-entry-meta">
                              <span class="history-entry-time">${esc(formatDateTimeVN(l.created_at))}</span>
                              <strong class="history-entry-actor">${esc(l.full_name || l.username)}</strong>
                              <span class="${badgeCls}">${esc(actionLabels[l.action] || l.action)}</span>
                              ${
                                parsed.changes.length > 0
                                  ? `<span class="history-diff-count">${parsed.changes.length} thay đổi</span>`
                                  : ""
                              }
                            </div>
                          </div>
                          <div class="history-entry-summary">${esc(parsed.summary)}</div>
                          ${
                            parsed.reason
                              ? `<div class="history-reason-box"><strong>Lý do:</strong> ${esc(parsed.reason)}</div>`
                              : ""
                          }
                          ${
                            parsed.changes.length > 0
                              ? renderStructuredDiffTableHtml(parsed.changes, {
                                  maxVisible: 6,
                                })
                              : ""
                          }
                        </div>
                      `;
                    })
                    .join("")
                : '<div style="text-align:center;color:var(--muted);padding:20px;">Chưa có nhật ký chi tiết cho báo giá này.</div>'
            }
          </div>
          <div style="font-size:11.5px;color:var(--muted);margin-top:8px;">Nhật ký lịch sử được lưu cố định trên máy chủ (không thể chỉnh sửa hay xóa).</div>
        `,
        onConfirm: () => {},
      });
    } catch (err) {
      toast("Không thể tải lịch sử báo giá: " + err.message);
    }
  }

  // ===========================================================================
  // TAB 3: XEM TRƯỚC & XUẤT BẢN IN PDF CHUẨN MẪU KYOWA KAKO (A4)
  // ===========================================================================
  function formatDateDMY(isoStr) {
    if (!isoStr) return "";
    const parts = isoStr.split("-");
    if (parts.length === 3) {
      return `${Number(parts[2])}/${Number(parts[1])}/${parts[0]}`;
    }
    return isoStr;
  }

  function formatQuoteNumberSplit(qNum) {
    if (!qNum) return "";
    const m = qNum.match(/^(\d{4})-(\d{3})-(\d{2})$/);
    if (m) {
      return `<span class="q-red">${m[1]} - &nbsp;</span><span class="q-black">${m[2]}</span><span class="q-red">&nbsp; - ${m[3].split("").join(" ")}</span>`;
    }
    return `<span class="q-red">${esc(qNum)}</span>`;
  }

  const PRINT_TEMPLATES = [
    {
      id: "classic",
      name: "Mẫu 1 (KKVN)",
      desc: "Mẫu chuẩn truyền thống KKVN",
      swatches: ["#b4c6e7", "#d9d9d9"],
    },
    {
      id: "executive",
      name: "Mẫu 2",
      desc: "Cao Cấp Navy & Xanh Kyowa",
      swatches: ["#1f3864", "#4e954d"],
    },
    {
      id: "kyowa-green",
      name: "Mẫu 3",
      desc: "Xanh Thương Hiệu Kyowa",
      swatches: ["#2e7d32", "#81c784"],
    },
    {
      id: "japanese-jis",
      name: "Mẫu 4",
      desc: "Chuẩn Tập Đoàn Nhật (JIS)",
      swatches: ["#111827", "#991b1b"],
    },
    {
      id: "luxury-gold",
      name: "Mẫu 5",
      desc: "VIP Navy & Vàng Kim",
      swatches: ["#0f172a", "#c59b27"],
    },
    {
      id: "crimson-fdi",
      name: "Mẫu 6",
      desc: "Đỏ Đô Tập Đoàn FDI",
      swatches: ["#991b1b", "#1f2937"],
    },
    {
      id: "tech-blueprint",
      name: "Mẫu 7",
      desc: "Kỹ Thuật Công Nghiệp (CAD)",
      swatches: ["#0c4a6e", "#0284c7"],
    },
    {
      id: "minimal-mono",
      name: "Mẫu 8",
      desc: "Tối Giản In Laser Đen Trắng",
      swatches: ["#111827", "#e5e7eb"],
    },
    {
      id: "emerald-teal",
      name: "Mẫu 9",
      desc: "Xanh Ngọc Lục Bảo",
      swatches: ["#0f766e", "#5eead4"],
    },
    {
      id: "royal-indigo",
      name: "Mẫu 10",
      desc: "Xanh Chàm Châu Âu",
      swatches: ["#312e81", "#818cf8"],
    },
    {
      id: "bronze-heritage",
      name: "Mẫu 11",
      desc: "Nâu Đồng Cổ Điển",
      swatches: ["#78350f", "#fde68a"],
    },
    {
      id: "slate-sidebar",
      name: "Mẫu 12",
      desc: "Cột Trái Hiện Đại",
      swatches: ["#0f172a", "#059669"],
    },

    // 10 Mẫu Đằm · Trang Nhã · Chín Chắn (Đa dạng bố cục đầu trang & ghi chú/ký duyệt)
    {
      id: "calm-sage",
      name: "Mẫu 13",
      desc: "Xanh Rêu Nhật · Ghi chú khung 2 cột + Dải ký song song đáy trang",
      swatches: ["#4a6b5d", "#eaf1ed"],
      group: "calm",
      calmLayout: "framed-double",
      footerStyle: "boxed-grid",
    },
    {
      id: "steel-slate",
      name: "Mẫu 14",
      desc: "Xanh Ghi Thép B2B · Ghi chú dạng bảng kỹ thuật kẻ ô gọn gàng",
      swatches: ["#475b70", "#ecf1f6"],
      group: "calm",
      calmLayout: "ledger-clean",
      footerStyle: "table-spec",
    },
    {
      id: "kyoto-washi",
      name: "Mẫu 15",
      desc: "Kem Giấy Washi · Tiêu đề Nhật căn giữa + Thanh 4 điều khoản tóm tắt",
      swatches: ["#6b5e4c", "#f3efe7"],
      group: "calm",
      calmLayout: "centered-japanese",
      footerStyle: "washi-kpi",
    },
    {
      id: "dusty-navy",
      name: "Mẫu 16",
      desc: "Xanh Lam Phấn · Dải tiêu đề đầu thư + Ghi chú kẻ nét thanh mảnh",
      swatches: ["#334e68", "#e8eff5"],
      group: "calm",
      calmLayout: "letterhead-classic",
      footerStyle: "lined-split",
    },
    {
      id: "pine-heritage",
      name: "Mẫu 17",
      desc: "Xanh Thông KKVN · Ghi chú khung 2 cột + Ô duyệt & Mộc cân đối",
      swatches: ["#2f5241", "#e8f1ec"],
      group: "calm",
      calmLayout: "classic-serene",
      footerStyle: "boxed-grid",
    },
    {
      id: "warm-taupe",
      name: "Mẫu 18",
      desc: "Nâu Trà Cổ Điển · Thanh tóm tắt 4 điều khoản + Khung duyệt rộng đáy trang",
      swatches: ["#6c584c", "#f2eeeb"],
      group: "calm",
      calmLayout: "centered-japanese",
      footerStyle: "washi-kpi",
    },
    {
      id: "mist-celadon",
      name: "Mẫu 19",
      desc: "Xanh Ngọc Gốm Nhật · 2 thẻ điều khoản bo góc + Khối ký đối xứng",
      swatches: ["#3d6b6e", "#e9f2f2"],
      group: "calm",
      calmLayout: "airy-minimal",
      footerStyle: "dual-cards",
    },
    {
      id: "charcoal-linen",
      name: "Mẫu 20",
      desc: "Xám Chì Kiến Trúc · Bảng điều khoản kỹ thuật chuẩn in laser",
      swatches: ["#434b54", "#eef0f2"],
      group: "calm",
      calmLayout: "ledger-clean",
      footerStyle: "table-spec",
    },
    {
      id: "muted-bordeaux",
      name: "Mẫu 21",
      desc: "Đỏ Nâu Rượu Vang Trầm · Dải đầu thư trang trọng + Ghi chú kẻ mảnh",
      swatches: ["#6e3b42", "#f5edef"],
      group: "calm",
      calmLayout: "letterhead-classic",
      footerStyle: "lined-split",
    },
    {
      id: "nordic-moss",
      name: "Mẫu 22",
      desc: "Xanh Ô Liu Xám · 2 thẻ điều khoản thoáng sạch + Khối ký đối xứng",
      swatches: ["#55604e", "#eef1ea"],
      group: "calm",
      calmLayout: "airy-minimal",
      footerStyle: "dual-cards",
    },
  ];

  function savePrintPrefs() {
    try {
      localStorage.setItem(
        "kkvn_print_prefs",
        JSON.stringify({
          printTemplate: state.printTemplate,
          printWatermark: state.printWatermark,
          printWatermarkOpacity: state.printWatermarkOpacity,
          printWatermarkSize: state.printWatermarkSize,
        }),
      );
    } catch {}
    if (state.activeQuote) {
      state.activeQuote.terms = state.activeQuote.terms || {};
      state.activeQuote.terms.print_template = state.printTemplate;
      state.activeQuote.terms.print_watermark = state.printWatermark;
      state.activeQuote.terms.print_watermark_opacity =
        state.printWatermarkOpacity;
      state.activeQuote.terms.print_watermark_size = state.printWatermarkSize;
    }
  }

  function setPrintTemplate(tplId) {
    state.printTemplate = tplId;
    savePrintPrefs();
    renderPrintView();
  }

  function togglePrintPicker() {
    state.printPickerOpen = !state.printPickerOpen;
    renderPrintView();
  }

  function togglePrintWatermark(checked) {
    state.printWatermark = Boolean(checked);
    savePrintPrefs();
    renderPrintView();
  }

  function setPrintWatermarkOpacity(val) {
    state.printWatermarkOpacity = Number(val || 0.1);
    savePrintPrefs();
    renderPrintView();
  }

  function setPrintWatermarkSize(val) {
    state.printWatermarkSize = Number(val || 490);
    savePrintPrefs();
    renderPrintView();
  }

  async function getTransparentWatermarkDataUrl(opacity = 0.1) {
    const key = String(Number(opacity).toFixed(3));
    if (state.watermarkDataUrlCache[key])
      return state.watermarkDataUrlCache[key];

    const rawDataUrl = await fetchImageAsDataUrl("/assets/kkvn_logo.jpg");
    if (!rawDataUrl) return null;

    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || img.width || 300;
          canvas.height = img.naturalHeight || img.height || 140;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          const alphaFactor = Math.max(0.02, Math.min(1, Number(opacity)));
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            // Biến nền trắng của logo JPG thành trong suốt hoàn toàn để không tạo mảng trắng khi làm watermark
            if (r > 235 && g > 235 && b > 235) {
              d[i + 3] = 0;
            } else {
              d[i + 3] = Math.round(d[i + 3] * alphaFactor);
            }
          }
          ctx.putImageData(imgData, 0, 0);
          const pngUrl = canvas.toDataURL("image/png");
          state.watermarkDataUrlCache[key] = pngUrl;
          resolve(pngUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    });
  }

  function buildFooterNotesAndSignHtml(
    q,
    t,
    stampInfo,
    footerStyle = "classic",
  ) {
    const mode = stampInfo?.mode || "none";
    let signContentHtml = "";
    if (mode === "small") {
      // Mã 22(1): Báo giá căn bản — mộc nhỏ + chữ ký người lập (không dùng chữ ký Giám đốc)
      signContentHtml = `
        <div class="kkvn-stamp-wrap kkvn-stamp-wrap-small">
          ${stampInfo.stampSrc ? `<img src="${stampInfo.stampSrc}" alt="Small Company Seal" class="kkvn-stamp-img kkvn-stamp-small">` : '<div style="height:68px"></div>'}
          <div class="kkvn-creator-sign-label">${esc(stampInfo.signerTitle || "Người lập báo giá")}</div>
          <div class="kkvn-creator-sign-name">${esc(stampInfo.signerName || "")}</div>
        </div>
      `;
    } else if (mode === "standard") {
      // Mã 22(3): Báo giá chính thức đã duyệt — mộc chuẩn + chữ ký Giám đốc
      signContentHtml = `
        <div class="kkvn-stamp-wrap">
          ${stampInfo.stampSrc ? `<img src="${stampInfo.stampSrc}" alt="Official Stamp" class="kkvn-stamp-img">` : '<div style="height:120px"></div>'}
          ${
            q.stamp_type === "tayninh" || q.stamp_type === "none"
              ? `
            <div style="font-weight:700;font-size:10.5pt;margin-top:4px;">${esc(stampInfo.signerName || q.signer_name || "NGUYỄN BẢO TRƯỜNG")}</div>
          `
              : ""
          }
        </div>
      `;
    } else {
      // Mã 22(2): Báo giá chính thức chưa duyệt / Đã hủy / Đã xóa — không hiển thị mộc & chữ ký Giám đốc
      signContentHtml = `
        <div class="kkvn-stamp-wrap">
          <div class="kkvn-unapproved-sign-placeholder">
            <div>${esc(stampInfo?.blockReason || "Cần Giám đốc duyệt trước khi xuất")}</div>
            <div style="font-size:7.5pt;font-weight:500;margin-top:4px;color:#7f1d1d;">(Chưa đóng dấu &amp; chưa có chữ ký Giám đốc)</div>
          </div>
        </div>
      `;
    }

    const valDays = esc(t.validity_days ?? 30);
    const dpFooter = resolveDeliveryPlace(t);
    const delPlaceVi = dpFooter.vi
      ? esc(dpFooter.vi)
      : '<span style="color:#b91c1c;font-style:italic;">(Chưa chọn địa điểm giao hàng)</span>';
    const delPlaceJp = dpFooter.jp ? esc(dpFooter.jp) : "";
    const delPlaceJpInline =
      dpFooter.jp && dpFooter.jp !== dpFooter.vi
        ? `<span class="calm-jp-sub"> / ${esc(dpFooter.jp)}</span>`
        : "";
    const delPlaceJpSub =
      dpFooter.jp && dpFooter.jp !== dpFooter.vi
        ? `<div class="calm-jp-sub">${esc(dpFooter.jp)}</div>`
        : "";
    const delDays = esc(t.delivery_days ?? q.lead_time_days ?? 180);
    const warMonths = esc(t.warranty_months ?? 12);
    const note5Html = `<div class="${t.note_5_highlight ? "kkvn-note-red" : ""}" style="white-space:pre-line;">${esc(t.note_5_vi || "")}</div>`;
    const paymentHtml = (t.payment_lines || [])
      .map((pl) => `<div>${esc(pl)}</div>`)
      .join("");
    const bankNameAcc = esc(
      t.bank_account_name_vi || "KYOWA KAKO VIETNAM CO.,LTD",
    );
    const bankAccNo = esc(t.bank_account_no || "3680022466");
    const bankBranch = esc(
      t.bank_name_vi || "BIDV Bank - Tan Binh Branch, HCMC",
    );

    // FOOTER A (boxed-grid): Khung điều khoản thương mại 2 cột toàn khổ + Dải ký duyệt song song đáy trang
    if (footerStyle === "boxed-grid") {
      return `
        <div class="kkvn-footer-grid calm-footer-stack">
          <div class="calm-footer-band calm-terms-box">
            <div class="calm-sec-heading">
              <span>記 ĐIỀU KHOẢN &amp; GHI CHÚ THƯƠNG MẠI</span>
              <span class="jp">取引条件・備考</span>
            </div>
            <div class="calm-terms-2col">
              <div class="calm-terms-col">
                <div class="calm-kv-row">
                  <span class="calm-note-num">①</span>
                  <div><strong>Thời hạn báo giá</strong><div class="calm-jp-sub">見積の有効期限</div></div>
                  <div><strong>${valDays}</strong> ngày <span class="calm-jp-sub">/ ${valDays} 日間</span></div>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">②</span>
                  <div><strong>Địa điểm giao</strong><div class="calm-jp-sub">Delivery先</div></div>
                  <div>${delPlaceVi}${delPlaceJpSub}</div>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">③</span>
                  <div><strong>Thời gian giao</strong><div class="calm-jp-sub">納期</div></div>
                  <div><strong>${delDays}</strong> Ngày (từ khi nhận cọc)<div class="calm-jp-sub">${delDays} 日間 (頭金を受けてから)</div></div>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">④</span>
                  <div><strong>Bảo hành</strong><div class="calm-jp-sub">保証期間</div></div>
                  <div><strong>${warMonths}</strong> Tháng (từ khi giao hàng)<div class="calm-jp-sub">${warMonths} か月（設置後から計算）</div></div>
                </div>
              </div>
              <div class="calm-terms-col right">
                ${
                  t.note_5_vi
                    ? `
                  <div style="display:flex;gap:5px;padding-bottom:4px;border-bottom:0.6px dotted var(--calm-border);margin-bottom:4px;">
                    <span class="calm-note-num">⑤</span>
                    <div>${note5Html}</div>
                  </div>
                `
                    : ""
                }
                <div style="display:flex;gap:5px;padding-bottom:4px;border-bottom:0.6px dotted var(--calm-border);margin-bottom:4px;">
                  <span class="calm-note-num">⑥</span>
                  <div>
                    <div><strong>Phương pháp thanh toán</strong> <span class="calm-jp-sub">支払方法</span></div>
                    <div style="margin-top:2px;">${paymentHtml}</div>
                  </div>
                </div>
                <div style="display:flex;gap:5px;">
                  <span class="calm-note-num">⑦</span>
                  <div style="flex:1;">
                    <div><strong>Thông tin tài khoản</strong> <span class="calm-jp-sub">記銀行口座</span></div>
                    <div class="calm-bank-card">
                      <div class="calm-bank-row"><span class="calm-bank-lbl">Chủ TK 口座名義:</span><span>${bankNameAcc}</span></div>
                      <div class="calm-bank-row"><span class="calm-bank-lbl">Số TK 口座番号:</span><strong style="color:var(--calm-ink);">${bankAccNo}</strong></div>
                      <div class="calm-bank-row"><span class="calm-bank-lbl">Ngân hàng 銀行名:</span><span>${bankBranch}</span></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="calm-footer-band calm-dual-sign">
            <div class="calm-sign-panel cust-approve">
              <div>
                <div class="calm-sign-title">見積承認 DUYỆT GIÁ BÁO</div>
              </div>
              <div class="calm-approve-date">
                <span>Ngày / 日: &nbsp; ……… / ……… / 202…</span>
                <span>Ký tên / 署名</span>
              </div>
            </div>
            <div class="calm-sign-panel">
              <div class="calm-sign-title">営業部 PHÒNG KINH DOANH · KYOWA KAKO VN</div>
              ${signContentHtml}
            </div>
          </div>
        </div>
      `;
    }

    // FOOTER B (table-spec): Bảng điều khoản kẻ ô kỹ thuật chuẩn xác (64%) + Cột Ký & Duyệt bên phải (36%)
    if (footerStyle === "table-spec") {
      return `
        <div class="kkvn-footer-grid calm-footer-table-grid">
          <div class="calm-footer-band">
            <table class="calm-spec-table">
              <thead>
                <tr>
                  <th colspan="2">記 GHI CHÚ &amp; ĐIỀU KHOẢN THƯƠNG MẠI <span style="font-weight:400;font-size:8pt;color:var(--calm-muted);float:right;">取引条件・備考</span></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="lbl">① Hiệu lực BG<div class="calm-jp-sub">見積有効期限</div></td>
                  <td><strong>${valDays} ngày</strong> <span class="calm-jp-sub">/ ${valDays} 日間</span></td>
                </tr>
                <tr>
                  <td class="lbl">② Giao hàng tại<div class="calm-jp-sub">Delivery先</div></td>
                  <td>${delPlaceVi}${delPlaceJpInline}</td>
                </tr>
                <tr>
                  <td class="lbl">③ Tiến độ giao<div class="calm-jp-sub">納期</div></td>
                  <td><strong>${delDays} Ngày</strong> (Tính từ khi nhận cọc)<div class="calm-jp-sub">${delDays} 日間 (頭金を受けてから)</div></td>
                </tr>
                <tr>
                  <td class="lbl">④ Bảo hành<div class="calm-jp-sub">保証期間</div></td>
                  <td><strong>${warMonths} Tháng</strong> (Tính từ khi giao hàng)<div class="calm-jp-sub">${warMonths} か月（設置後から計算）</div></td>
                </tr>
                ${
                  t.note_5_vi
                    ? `
                  <tr>
                    <td class="lbl">⑤ Lưu ý kỹ thuật<div class="calm-jp-sub">特記事項</div></td>
                    <td>${note5Html}</td>
                  </tr>
                `
                    : ""
                }
                <tr>
                  <td class="lbl">⑥ Thanh toán<div class="calm-jp-sub">支払方法</div></td>
                  <td>${paymentHtml}</td>
                </tr>
                <tr>
                  <td class="lbl">⑦ Tài khoản NH<div class="calm-jp-sub">記銀行口座</div></td>
                  <td style="background:var(--calm-tint-soft);">
                    <div><strong>${bankNameAcc}</strong></div>
                    <div>STK 口座番号: <strong style="color:var(--calm-ink);">${bankAccNo}</strong></div>
                    <div class="calm-jp-sub" style="color:#334155;">Ngân hàng 銀行名: ${bankBranch}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="calm-footer-band calm-right-stack">
            <div class="calm-sign-panel" style="flex:1;">
              <div class="calm-sign-title">営業部 Phòng Kinh Doanh</div>
              ${signContentHtml}
            </div>
            <div class="calm-sign-panel cust-approve" style="min-height:76px;">
              <div>
                <div class="calm-sign-title" style="font-size:8.6pt;">見積承認 Duyệt giá báo</div>
              </div>
              <div class="calm-approve-date">
                <span>…… / …… / 202…</span>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // FOOTER C (washi-kpi): Dải 4 ô điều khoản chính trên cùng + Lưu ý/Thanh toán/NH bên trái & Mộc phải + Thanh duyệt rộng đáy trang
    if (footerStyle === "washi-kpi") {
      return `
        <div class="kkvn-footer-grid calm-footer-stack">
          <div class="calm-footer-band calm-kpi-strip">
            <div class="calm-kpi-cell">
              <div class="k-lbl">① HIỆU LỰC BÁO GIÁ</div>
              <div class="k-val">${valDays} ngày</div>
              <div class="calm-jp-sub">有効期限: ${valDays} 日間</div>
            </div>
            <div class="calm-kpi-cell">
              <div class="k-lbl">② ĐỊA ĐIỂM GIAO HÀNG</div>
              <div class="k-val" style="font-size:8.5pt;">${delPlaceVi}</div>
              ${delPlaceJpSub}
            </div>
            <div class="calm-kpi-cell">
              <div class="k-lbl">③ THỜI GIAN GIAO</div>
              <div class="k-val">${delDays} ngày (từ khi nhận cọc)</div>
              <div class="calm-jp-sub">納期: ${delDays} 日間</div>
            </div>
            <div class="calm-kpi-cell">
              <div class="k-lbl">④ BẢO HÀNH</div>
              <div class="k-val">${warMonths} tháng</div>
              <div class="calm-jp-sub">保証期間: ${warMonths} か月</div>
            </div>
          </div>

          <div class="calm-footer-band calm-washi-mid">
            <div style="font-size:8.7pt;line-height:1.45;">
              ${
                t.note_5_vi
                  ? `
                <div style="display:flex;gap:6px;margin-bottom:5px;">
                  <span class="calm-note-num">⑤</span>
                  <div>${note5Html}</div>
                </div>
              `
                  : ""
              }
              <div style="display:flex;gap:6px;margin-bottom:5px;">
                <span class="calm-note-num">⑥</span>
                <div>
                  <div><strong>Phương pháp thanh toán</strong> <span class="calm-jp-sub">支払方法</span></div>
                  <div style="margin-top:2px;">${paymentHtml}</div>
                </div>
              </div>
              <div style="display:flex;gap:6px;">
                <span class="calm-note-num">⑦</span>
                <div style="flex:1;">
                  <div><strong>Thông tin tài khoản ngân hàng</strong> <span class="calm-jp-sub">記銀行口座</span></div>
                  <div class="calm-bank-card">
                    <div class="calm-bank-row"><span class="calm-bank-lbl">Tên TK 口座名義:</span><span>${bankNameAcc}</span></div>
                    <div class="calm-bank-row"><span class="calm-bank-lbl">Số TK 口座番号:</span><strong style="color:var(--calm-ink);">${bankAccNo}</strong></div>
                    <div class="calm-bank-row"><span class="calm-bank-lbl">Ngân hàng 銀行名:</span><span>${bankBranch}</span></div>
                  </div>
                </div>
              </div>
            </div>

            <div class="calm-sign-panel">
              <div class="calm-sign-title">営業部 Phòng Kinh Doanh</div>
              ${signContentHtml}
            </div>
          </div>

          <div class="calm-footer-band calm-wide-approval">
            <div>
              <strong style="color:var(--calm-ink);">見積承認 DUYỆT GIÁ BÁO</strong>
            </div>
            <div style="text-align:right;white-space:nowrap;color:var(--calm-muted);font-weight:700;">
              Ngày / 日: &nbsp;&nbsp; …… / …… / 202…
            </div>
          </div>
        </div>
      `;
    }

    // FOOTER D (lined-split): Danh sách ghi chú kẻ nét ngang tinh tế (62%) + Cột Mộc & Thẻ Ngân Hàng cân đối (38%)
    if (footerStyle === "lined-split") {
      return `
        <div class="kkvn-footer-grid calm-lined-grid">
          <div class="calm-footer-band">
            <div style="font-size:9.2pt;font-weight:700;color:var(--calm-ink);border-bottom:1.4px solid var(--calm-primary);padding-bottom:3px;margin-bottom:3px;">
              記 GHI CHÚ &amp; ĐIỀU KHOẢN <span class="calm-jp-sub" style="float:right;">備考・条件</span>
            </div>
            <div class="calm-lined-item">
              <span class="calm-note-num">①</span>
              <div><strong>Thời hạn BG</strong><div class="calm-jp-sub">見積有効期限</div></div>
              <div><strong>${valDays} ngày</strong> <span class="calm-jp-sub">/ ${valDays} 日間</span></div>
            </div>
            <div class="calm-lined-item">
              <span class="calm-note-num">②</span>
              <div><strong>Địa điểm giao</strong><div class="calm-jp-sub">Delivery先</div></div>
              <div>${delPlaceVi}<div class="calm-jp-sub">${delPlaceJp}</div></div>
            </div>
            <div class="calm-lined-item">
              <span class="calm-note-num">③</span>
              <div><strong>Thời gian giao</strong><div class="calm-jp-sub">納期</div></div>
              <div><strong>${delDays} Ngày</strong> (từ khi nhận cọc)<div class="calm-jp-sub">${delDays} 日間 (頭金を受けてから)</div></div>
            </div>
            <div class="calm-lined-item">
              <span class="calm-note-num">④</span>
              <div><strong>Bảo hành</strong><div class="calm-jp-sub">保証期間</div></div>
              <div><strong>${warMonths} Tháng</strong> (từ khi giao hàng)<div class="calm-jp-sub">${warMonths} か月（設置後から計算）</div></div>
            </div>
            ${
              t.note_5_vi
                ? `
              <div class="calm-lined-item">
                <span class="calm-note-num">⑤</span>
                <div><strong>Lưu ý</strong><div class="calm-jp-sub">特記事項</div></div>
                <div>${note5Html}</div>
              </div>
            `
                : ""
            }
            <div class="calm-lined-item">
              <span class="calm-note-num">⑥</span>
              <div><strong>Thanh toán</strong><div class="calm-jp-sub">支払方法</div></div>
              <div>${paymentHtml}</div>
            </div>
            <div class="kkvn-approval-box" style="width:100%;height:58px;margin-top:8px;">
              <div style="display:flex;justify-content:space-between;">
                <span>見積承認 Duyệt giá báo</span>
                <span style="font-weight:400;color:var(--calm-muted);">…… / …… / 202…</span>
              </div>
            </div>
          </div>

          <div class="calm-footer-band calm-right-stack">
            <div class="calm-sign-panel">
              <div class="calm-sign-title">営業部 Phòng Kinh Doanh</div>
              ${signContentHtml}
            </div>
            <div class="calm-bank-card" style="margin-top:0;padding:7px 9px;">
              <div style="font-weight:700;color:var(--calm-ink);margin-bottom:3px;border-bottom:0.75px solid var(--calm-border);padding-bottom:2px;">
                ⑦ Tài khoản ngân hàng <span class="calm-jp-sub">記銀行口座</span>
              </div>
              <div><span class="calm-bank-lbl">Chủ TK:</span> <strong>${bankNameAcc}</strong></div>
              <div><span class="calm-bank-lbl">Số TK:</span> <strong style="color:var(--calm-ink);font-size:9.3pt;">${bankAccNo}</strong></div>
              <div><span class="calm-bank-lbl">Ngân hàng:</span> ${bankBranch}</div>
            </div>
          </div>
        </div>
      `;
    }

    // FOOTER E (dual-cards): 2 thẻ điều khoản bo góc độc lập + Khối ký duyệt đối xứng đáy trang
    if (footerStyle === "dual-cards") {
      return `
        <div class="kkvn-footer-grid calm-footer-stack">
          <div class="calm-footer-band calm-cards-2col">
            <div class="calm-term-card">
              <div class="calm-sec-heading">
                <span>①–⑤ Giao nhận, Bảo hành &amp; Lưu ý</span>
                <span class="jp">納期・保証</span>
              </div>
              <div class="calm-term-card-body">
                <div class="calm-kv-row">
                  <span class="calm-note-num">①</span>
                  <strong>Hiệu lực BG</strong>
                  <span><strong>${valDays} ngày</strong> <span class="calm-jp-sub">(${valDays} 日間)</span></span>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">②</span>
                  <strong>Địa điểm giao</strong>
                  <span>${delPlaceVi}${delPlaceJpInline}</span>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">③</span>
                  <strong>Thời gian giao</strong>
                  <span><strong>${delDays} ngày</strong> (từ khi nhận cọc) <span class="calm-jp-sub">/ ${delDays} 日間</span></span>
                </div>
                <div class="calm-kv-row">
                  <span class="calm-note-num">④</span>
                  <strong>Bảo hành</strong>
                  <span><strong>${warMonths} tháng</strong> (từ khi giao hàng) <span class="calm-jp-sub">/ ${warMonths} か月</span></span>
                </div>
                ${
                  t.note_5_vi
                    ? `
                  <div style="display:flex;gap:5px;padding-top:4px;">
                    <span class="calm-note-num">⑤</span>
                    <div>${note5Html}</div>
                  </div>
                `
                    : ""
                }
              </div>
            </div>

            <div class="calm-term-card">
              <div class="calm-sec-heading">
                <span>⑥–⑦ Thanh toán &amp; Tài khoản NH</span>
                <span class="jp">支払・銀行口座</span>
              </div>
              <div class="calm-term-card-body">
                <div style="display:flex;gap:5px;padding-bottom:5px;border-bottom:0.8px dashed var(--calm-border);margin-bottom:5px;">
                  <span class="calm-note-num">⑥</span>
                  <div>
                    <strong>Phương pháp thanh toán</strong> <span class="calm-jp-sub">支払方法</span>
                    <div style="margin-top:2px;">${paymentHtml}</div>
                  </div>
                </div>
                <div style="display:flex;gap:5px;">
                  <span class="calm-note-num">⑦</span>
                  <div style="flex:1;">
                    <strong>Thông tin chuyển khoản</strong> <span class="calm-jp-sub">記銀行口座</span>
                    <div class="calm-bank-card">
                      <div><strong>${bankNameAcc}</strong></div>
                      <div>STK: <strong style="color:var(--calm-ink);">${bankAccNo}</strong></div>
                      <div class="calm-jp-sub" style="color:#334155;">${bankBranch}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="calm-footer-band calm-sym-sign">
            <div class="calm-sym-col left">
              <div>
                <div class="calm-sign-title">見積承認 DUYỆT BÁO GIÁ</div>
              </div>
              <div class="calm-approve-date">
                <span>Ngày / 日: …… / …… / 202…</span>
              </div>
            </div>
            <div class="calm-sym-col">
              <div class="calm-sign-title">営業部 PHÒNG KINH DOANH · KYOWA KAKO VN</div>
              ${signContentHtml}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="kkvn-footer-grid">
        <div class="kkvn-notes-col">
          <div class="kkvn-notes-title">記 Ghi chú</div>

          <div class="kkvn-note-item">
            <span>①</span>
            <div>
              <div>Thời hạn báo giá &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: &nbsp; <strong>${esc(t.validity_days ?? 30)}</strong> &nbsp; ngày</div>
              <div>見積の有効期限 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: &nbsp; <strong>${esc(t.validity_days ?? 30)}</strong> &nbsp; 日間</div>
            </div>
          </div>

          <div class="kkvn-note-item">
            <span>②</span>
            <div>
              <div>Địa điểm giao hàng &nbsp;: &nbsp; ${delPlaceVi}</div>
              ${delPlaceJp ? `<div>Delivery先 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: &nbsp; ${delPlaceJp}</div>` : ""}
            </div>
          </div>

          <div class="kkvn-note-item">
            <span>③</span>
            <div>
              <div>Thời gian giao hàng : &nbsp; <strong>${esc(t.delivery_days ?? q.lead_time_days ?? 180)}</strong> Ngày (Tính từ khi nhận cọc)</div>
              <div>納期日.月.年 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: &nbsp; <strong>${esc(t.delivery_days ?? q.lead_time_days ?? 180)}</strong> 日間 (頭金を受けてから)</div>
            </div>
          </div>

          <div class="kkvn-note-item">
            <span>④</span>
            <div>
              <div>Thời hạn bảo hành &nbsp;&nbsp;: &nbsp; <strong>${esc(t.warranty_months ?? 12)}</strong> Tháng (Tính từ khi giao hàng)</div>
              <div>保証期間は設置後: &nbsp; <strong>${esc(t.warranty_months ?? 12)}</strong> か月（設置後から計算）</div>
            </div>
          </div>

          <div class="kkvn-note-item">
            <span>⑤</span>
            <div class="${t.note_5_highlight ? "kkvn-note-red" : ""}" style="white-space:pre-line;">${esc(t.note_5_vi || "")}</div>
          </div>

          <div class="kkvn-note-item">
            <span>⑥</span>
            <div>
              <div>Phương pháp thanh toán 支払方法 :</div>
              ${(t.payment_lines || []).map((pl) => `<div style="padding-left:6px;">${esc(pl)}</div>`).join("")}
            </div>
          </div>

          <div class="kkvn-note-item">
            <span>⑦</span>
            <div>
              <div>Thông tin tài khoản &nbsp; 記銀行口座</div>
              <div style="padding-left:8px;">
                Tên tài khoản 口座名義 : &nbsp; ${esc(t.bank_account_name_vi || "KYOWA KAKO VIETNAM CO.,LTD")}<br>
                Số tài khoản 口座番号 &nbsp;: &nbsp; <strong>${esc(t.bank_account_no || "3680022466")}</strong><br>
                Ngân hàng 銀行名 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: &nbsp; ${esc(t.bank_name_vi || "BIDV Bank - Tan Binh Branch, HCMC")}
              </div>
            </div>
          </div>

          <div class="kkvn-approval-box">
            <div style="display:flex;justify-content:space-between;">
              <span>見積承認 Duyệt giá báo</span>
              <span>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; / &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; /</span>
            </div>
          </div>
        </div>

        <div class="kkvn-sign-col">
          <div style="font-weight:700;margin-bottom:4px;">営業部 Phòng Kinh Doanh</div>
          ${signContentHtml}
        </div>
      </div>
    `;
  }

  // Mã 29: Gắn cờ xen kẽ nền (odd/even) & vị trí đầu/cuối nhóm Thông số con theo từng hạng mục
  function annotateRenderedRowBands(rows = []) {
    let blockIdx = 0;
    let curBand = "odd";
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (
        r.kind === "sec_header" ||
        r.kind === "system_header" ||
        r.kind === "subtotal"
      ) {
        blockIdx = 0;
        curBand = "odd";
        continue;
      }
      if (r.kind === "item") {
        if (r.rowClass === "system-header-row") {
          blockIdx = 0;
          curBand = "odd";
          r.band = "odd";
        } else {
          blockIdx++;
          curBand = blockIdx % 2 === 1 ? "odd" : "even";
          r.band = curBand;
        }
        const nextR = rows[i + 1];
        r.hasDetails = Boolean(
          nextR && (nextR.kind === "spec_line" || nextR.kind === "sub_line"),
        );
      } else if (r.kind === "spec_line" || r.kind === "sub_line") {
        r.band = curBand;
        const nextR = rows[i + 1];
        r.isLastDetail = !(
          nextR &&
          (nextR.kind === "spec_line" || nextR.kind === "sub_line")
        );
      }
    }
    return rows;
  }

  function buildRenderedQuoteRows(q) {
    const res = buildRenderedQuoteRowsInner(q);
    res.rows = annotateRenderedRowBands(res.rows || []);
    return res;
  }

  function buildRenderedQuoteRowsInner(q) {
    const t = q?.terms || {};
    const mode = t.price_display_mode || "itemized";
    const specLevel = t.spec_detail_level || "detailed";
    // Mã 27 (nhóm Khác luôn ở cuối cùng) + Mã 28 (bỏ % khỏi dòng Phí quản lý, thiết kế, vận hành)
    const sections = getOrderedSectionsCopy(q?.sections || []).map((sec) => ({
      ...sec,
      items: (sec.items || []).map((it) => {
        if (!isMgmtFeeItem(it)) return it;
        const clean = sanitizeMgmtFeeText(it);
        return { ...it, name_vi: clean.name_vi, specs_text: clean.specs_text };
      }),
    }));
    const rows = [];
    const romanLabels = [
      "I",
      "II",
      "III",
      "IV",
      "V",
      "VI",
      "VII",
      "VIII",
      "IX",
      "X",
    ];

    const fmtSpec = (txt) => formatSpecForLevel(txt, specLevel);

    const activeSections = sections.filter((sec) =>
      (sec.items || []).some(
        (it) => it.included !== false && !isSystemHeaderItem(it),
      ),
    );
    const hasMultipleSections = activeSections.length > 1;

    function getSectionTotalLabel(sec, secIdx) {
      if (sec.subtotalLabel && sec.subtotalLabel.trim())
        return sec.subtotalLabel.trim();
      const rawTitle = String(sec.title || sec.code || "").trim();
      if (rawTitle) {
        const prefixMatch = rawTitle.match(/^([A-Za-z0-9]+|[IVX]+)\s*[\.\/]/);
        if (prefixMatch) return `TOTAL (${prefixMatch[1]})`;
        return `TOTAL – ${rawTitle}`;
      }
      return `TOTAL (${indexToAlpha(secIdx)})`;
    }

    function getSubBlockTotalLabel(blk, bIdx) {
      const code = String(blk?.header?.stt || "")
        .trim()
        .replace(/\.$/, "");
      if (code) return `TOTAL (${code})`;
      return `TOTAL (Hệ ${bIdx + 1})`;
    }

    function pushItemDetailLines(it, baseIndent = 1) {
      const sp = fmtSpec(it.specs_text || "");
      if (sp) {
        rows.push({ kind: "spec_line", text: sp, indentLevel: baseIndent });
      }
      if (it.sub_lines && it.sub_lines.length > 0) {
        it.sub_lines.forEach((sl) => {
          const rawText = String(sl.text || "");
          const isPlus = rawText.startsWith("   +");
          const displayTxt = sl.is_spec_box
            ? fmtSpec(rawText.trim())
            : rawText.trim();
          if (!displayTxt) return;
          const displayRemark =
            specLevel === "basic" && sl.is_spec_box ? "" : sl.remark || "";
          rows.push({
            kind: "sub_line",
            text: displayTxt,
            rightText: sl.right_text || "",
            remark: displayRemark,
            indentLevel: isPlus ? baseIndent + 1 : baseIndent,
          });
        });
      }
    }

    function pushPricedHeaderItemRow(hdr, hidePrices = false) {
      rows.push({
        kind: "item",
        stt: String(hdr.stt || "").trim(),
        title:
          `${hdr.name_jp ? hdr.name_jp + " " : ""}${hdr.name_vi || ""}`.trim(),
        unit: hdr.unit || "",
        qty: hdr.quantity || 1,
        unitPrice: hidePrices ? null : hdr.unit_price,
        totalPrice: hidePrices ? null : hdr.total_price,
        remark: hdr.remark || "",
        hidePrices,
        rowClass: "system-header-row",
      });
      pushItemDetailLines(hdr, 1);
    }

    if (mode === "single_total") {
      // Mã 06 & Yêu cầu hiển thị Total từng khu vực/hệ: ẩn giá thiết bị lẻ, vẫn hiện dòng TOTAL của từng hệ/khu vực trước khi sang khu vực tiếp theo
      let emittedSecTotals = 0;
      sections.forEach((sec, sIdx) => {
        const activeAll = (sec.items || []).filter(
          (it) => it.included !== false,
        );
        const activeReal = activeAll.filter((it) => !isSystemHeaderItem(it));
        if (activeReal.length === 0) return;

        if (sec.title && sec.title.trim()) {
          rows.push({ kind: "sec_header", title: sec.title });
        }

        const subBlocks = splitSectionIntoSubBlocks(activeAll).filter(
          (b) =>
            getBlockPricedItems(b).length > 0 ||
            b.items.some((x) => x.included !== false),
        );
        const showPerSubBlockTotal =
          subBlocks.length >= 2 && subBlocks.some((b) => Boolean(b.header));

        subBlocks.forEach((blk, bIdx) => {
          if (blk.header) {
            if (blk.headerIsPriced && hasItemPricing(blk.header)) {
              pushPricedHeaderItemRow(blk.header, true);
            } else {
              rows.push({
                kind: "system_header",
                stt: String(blk.header.stt || "").trim(),
                title:
                  `${blk.header.name_jp ? blk.header.name_jp + " " : ""}${blk.header.name_vi || ""}`.trim(),
              });
            }
          }
          let runningStt = 1;
          const blkSubItems = blk.items.filter((x) => x.included !== false);
          blkSubItems.forEach((it) => {
            const customOrSeqStt =
              String(it.stt || "").trim() || String(runningStt);
            rows.push({
              kind: "item",
              stt: customOrSeqStt,
              title: `${it.name_jp ? it.name_jp + " " : ""}${it.name_vi || ""}`,
              unit: it.unit || "",
              qty: it.quantity || 1,
              unitPrice: null,
              totalPrice: null,
              remark: it.remark || "",
              hidePrices: true,
              rowClass: "",
            });
            runningStt++;
            pushItemDetailLines(it, 1);
          });
          const blkPriced = getBlockPricedItems(blk);
          if (showPerSubBlockTotal && blkPriced.length > 0) {
            const blkTotal = blkPriced.reduce(
              (sum, x) => sum + Number(x.total_price || 0),
              0,
            );
            rows.push({
              kind: "subtotal",
              label: getSubBlockTotalLabel(blk, bIdx),
              amount: blkTotal,
              isSubSystem: true,
            });
          }
        });

        if (hasMultipleSections || sec.showSubtotal || showPerSubBlockTotal) {
          rows.push({
            kind: "subtotal",
            label: getSectionTotalLabel(sec, sIdx),
            amount: sec.subtotal,
          });
          emittedSecTotals++;
        }
      });

      if (emittedSecTotals === 0) {
        rows.push({
          kind: "subtotal",
          label:
            t.total_label_before_tax ||
            "TỔNG GIÁ TRỌN GÓI TRƯỚC THUẾ (TOTAL Before TAX)",
          amount: q.subtotal_before_tax,
        });
        return { rows, showBeforeTaxInSummary: false, mode, specLevel };
      }
      return {
        rows,
        showBeforeTaxInSummary: emittedSecTotals > 1,
        mode,
        specLevel,
      };
    }

    if (mode === "per_section") {
      // Mã 06 & Yêu cầu hiển thị Total từng khu vực/hệ: 1 giá trọn gói cho từng hệ/khu vực + dòng TOTAL rõ ràng trước khi chuyển sang hệ/khu vực tiếp theo
      let secDisplayIdx = 0;
      let emittedSecTotals = 0;

      sections.forEach((sec, sIdx) => {
        const activeAll = (sec.items || []).filter(
          (it) => it.included !== false,
        );
        const activeReal = activeAll.filter((it) => !isSystemHeaderItem(it));
        if (activeReal.length === 0) return;

        const subBlocks = splitSectionIntoSubBlocks(activeAll).filter(
          (b) => getBlockPricedItems(b).length > 0,
        );
        const hasMultipleSystemHeaders = subBlocks.some((b) =>
          Boolean(b.header),
        );

        if (hasMultipleSystemHeaders) {
          if (sec.title && sec.title.trim()) {
            rows.push({ kind: "sec_header", title: sec.title });
          }
          subBlocks.forEach((blk, bIdx) => {
            const blkItems = getBlockPricedItems(blk);
            if (blkItems.length === 0) return;
            const blkTotal = blkItems.reduce(
              (sum, x) => sum + Number(x.total_price || 0),
              0,
            );
            const blkStt = blk.header
              ? String(blk.header.stt || "").trim() ||
                `${getSectionLetterPrefix(sec, sIdx)}${bIdx + 1}`
              : romanLabels[secDisplayIdx] || String(secDisplayIdx + 1);
            secDisplayIdx++;
            const blkTitle = blk.header
              ? `${blk.header.name_jp ? blk.header.name_jp + " " : ""}${blk.header.name_vi || ""}`.trim()
              : sec.title && sec.title.trim()
                ? sec.title.trim()
                : `Hệ thống ${secDisplayIdx}`;
            rows.push({
              kind: "item",
              stt: blkStt,
              title: blkTitle,
              unit: "Hệ / Gói",
              qty: 1,
              unitPrice: blkTotal,
              totalPrice: blkTotal,
              // remark: `${blkItems.length} hạng mục`,
              hidePrices: false,
              rowClass: "bundle-section-row",
            });
            blkItems.forEach((it) => {
              const itemLabel = `- ${it.name_jp ? it.name_jp + " " : ""}${it.name_vi || ""}`;
              rows.push({
                kind: "sub_line",
                text: itemLabel,
                rightText: `x ${it.quantity || 1} ${it.unit || ""}`.trim(),
                remark: it.remark || "",
                indentLevel: 1,
              });
              pushItemDetailLines(it, 2);
            });
            if (subBlocks.length >= 2) {
              rows.push({
                kind: "subtotal",
                label: getSubBlockTotalLabel(blk, bIdx),
                amount: blkTotal,
                isSubSystem: true,
              });
            }
          });
          rows.push({
            kind: "subtotal",
            label: getSectionTotalLabel(sec, sIdx),
            amount: sec.subtotal,
          });
          emittedSecTotals++;
          return;
        }

        const secStt = romanLabels[secDisplayIdx] || String(secDisplayIdx + 1);
        secDisplayIdx++;
        const secTitle =
          sec.title && sec.title.trim()
            ? sec.title.trim()
            : `Hệ thống / Khu vực ${secDisplayIdx}`;
        rows.push({
          kind: "item",
          stt: secStt,
          title: secTitle,
          unit: "Hệ / Gói",
          qty: 1,
          unitPrice: sec.subtotal,
          totalPrice: sec.subtotal,
          // remark: `${activeReal.length} hạng mục`,
          hidePrices: false,
          rowClass: "bundle-section-row",
        });
        activeReal.forEach((it) => {
          const itemLabel = `- ${it.name_jp ? it.name_jp + " " : ""}${it.name_vi || ""}`;
          rows.push({
            kind: "sub_line",
            text: itemLabel,
            rightText: `x ${it.quantity || 1} ${it.unit || ""}`.trim(),
            remark: it.remark || "",
            indentLevel: 1,
          });
          pushItemDetailLines(it, 2);
        });
        rows.push({
          kind: "subtotal",
          label: getSectionTotalLabel(sec, sIdx),
          amount: sec.subtotal,
        });
        emittedSecTotals++;
      });

      return {
        rows,
        showBeforeTaxInSummary: emittedSecTotals > 1,
        mode,
        specLevel,
      };
    }

    if (mode === "custom_groups") {
      // Mã 07 & Mã 16: Gộp nhóm linh hoạt — giữ nguyên Tiêu đề hệ (cả tiêu đề thuần và dòng có giá), tôn trọng STT người dùng nhập & hiện Total từng hệ/khu vực
      const allActiveItems = [];
      sections.forEach((sec, sIdx) => {
        const subBlocks = splitSectionIntoSubBlocks(
          (sec.items || []).filter((it) => it.included !== false),
        );
        subBlocks.forEach((blk, bIdx) => {
          getBlockPricedItems(blk).forEach((it) => {
            allActiveItems.push({ it, sIdx, bIdx });
          });
        });
      });

      const groupSecMap = new Map();
      const groupBlockMap = new Map();
      allActiveItems.forEach(({ it, sIdx, bIdx }) => {
        const g = String(it.merge_group || "").trim();
        if (!g) return;
        if (!groupSecMap.has(g)) groupSecMap.set(g, new Set());
        groupSecMap.get(g).add(sIdx);
        if (!groupBlockMap.has(g)) groupBlockMap.set(g, new Set());
        groupBlockMap.get(g).add(`${sIdx}:${bIdx}`);
      });
      const crossSecGroups = new Set(
        Array.from(groupSecMap.entries())
          .filter(([, set]) => set.size > 1)
          .map(([g]) => g),
      );
      const crossBlockGroups = new Set(
        Array.from(groupBlockMap.entries())
          .filter(([, set]) => set.size > 1)
          .map(([g]) => g),
      );
      const emittedGroups = new Set();
      let emittedSecTotals = 0;

      sections.forEach((sec, sIdx) => {
        const activeAll = (sec.items || []).filter(
          (it) => it.included !== false,
        );
        const activeReal = activeAll.filter((it) => !isSystemHeaderItem(it));
        if (activeReal.length === 0) return;

        const secHasCrossSecGroup = activeReal.some((it) =>
          crossSecGroups.has(String(it.merge_group || "").trim()),
        );
        const subBlocks = splitSectionIntoSubBlocks(activeAll).filter(
          (b) => b.header || b.items.some((x) => x.included !== false),
        );
        const showPerSubBlockTotal =
          subBlocks.length >= 2 && subBlocks.some((b) => Boolean(b.header));

        const secRenderedEntries = [];
        subBlocks.forEach((blk, bIdx) => {
          const blkEntries = [];
          let localStt = 1;
          const headerRenderedAsItem = Boolean(
            blk.header && blk.headerIsPriced && hasItemPricing(blk.header),
          );
          if (blk.header && !headerRenderedAsItem) {
            blkEntries.push({
              type: "sys_hdr",
              stt: String(blk.header.stt || "").trim(),
              title:
                `${blk.header.name_jp ? blk.header.name_jp + " " : ""}${blk.header.name_vi || ""}`.trim(),
            });
          }
          const blkActive = getBlockPricedItems(blk);
          blkActive.forEach((it) => {
            const isHdrRow = Boolean(headerRenderedAsItem && it === blk.header);
            const gName = String(it.merge_group || "").trim();
            if (!gName) {
              const singleStt = isHdrRow
                ? String(it.stt || "").trim()
                : it.stt_custom && String(it.stt || "").trim()
                  ? String(it.stt).trim()
                  : String(it.stt || "").trim() || String(localStt);
              if (!isHdrRow) localStt++;
              blkEntries.push({
                type: "single",
                stt: singleStt,
                it,
                rowClass: isHdrRow ? "system-header-row" : "",
              });
            } else if (!emittedGroups.has(gName)) {
              emittedGroups.add(gName);
              const members = allActiveItems
                .filter((x) => String(x.it.merge_group || "").trim() === gName)
                .map((x) => x.it);
              const groupTotal = members.reduce(
                (sum, m) => sum + Number(m.total_price || 0),
                0,
              );
              blkEntries.push({
                type: "group",
                stt: isHdrRow
                  ? String(it.stt || "").trim()
                  : String(localStt++),
                gName,
                members,
                groupTotal,
              });
            }
          });
          if (blkEntries.length > 0) {
            const blkTotal = blkActive.reduce(
              (sum, x) => sum + Number(x.total_price || 0),
              0,
            );
            const blkHasCrossBlockGroup = blkActive.some((x) =>
              crossBlockGroups.has(String(x.merge_group || "").trim()),
            );
            secRenderedEntries.push({
              blk,
              bIdx,
              blkEntries,
              blkTotal,
              blkHasCrossBlockGroup,
              hasActiveItems: blkActive.length > 0,
            });
          }
        });

        if (secRenderedEntries.length === 0) return;

        if (sec.title && sec.title.trim()) {
          rows.push({ kind: "sec_header", title: sec.title });
        }

        secRenderedEntries.forEach(
          ({
            blk,
            bIdx,
            blkEntries,
            blkTotal,
            blkHasCrossBlockGroup,
            hasActiveItems,
          }) => {
            blkEntries.forEach((entry) => {
              if (entry.type === "sys_hdr") {
                rows.push({
                  kind: "system_header",
                  stt: entry.stt,
                  title: entry.title,
                });
              } else if (entry.type === "single") {
                const it = entry.it;
                rows.push({
                  kind: "item",
                  stt: entry.stt,
                  title: `${it.name_jp ? it.name_jp + " " : ""}${it.name_vi || ""}`,
                  unit: it.unit || "",
                  qty: it.quantity || 1,
                  unitPrice: it.unit_price,
                  totalPrice: it.total_price,
                  remark: it.remark || "",
                  hidePrices: false,
                  rowClass: entry.rowClass || "",
                });
                pushItemDetailLines(it, 1);
              } else {
                rows.push({
                  kind: "item",
                  stt: entry.stt,
                  title: entry.gName,
                  unit: "Gói / Set",
                  qty: 1,
                  unitPrice: entry.groupTotal,
                  totalPrice: entry.groupTotal,
                  // remark: `Gộp ${entry.members.length} mục`,
                  hidePrices: false,
                  rowClass: "group-parent-row",
                });
                entry.members.forEach((mem) => {
                  rows.push({
                    kind: "sub_line",
                    text: `- ${mem.name_jp ? mem.name_jp + " " : ""}${mem.name_vi || ""}`,
                    rightText:
                      `x ${mem.quantity || 1} ${mem.unit || ""}`.trim(),
                    remark: mem.remark || "",
                    indentLevel: 1,
                  });
                  pushItemDetailLines(mem, 2);
                });
              }
            });
            if (
              showPerSubBlockTotal &&
              !blkHasCrossBlockGroup &&
              hasActiveItems
            ) {
              rows.push({
                kind: "subtotal",
                label: getSubBlockTotalLabel(blk, bIdx),
                amount: blkTotal,
                isSubSystem: true,
              });
            }
          },
        );

        if (
          !secHasCrossSecGroup &&
          (hasMultipleSections || sec.showSubtotal || showPerSubBlockTotal)
        ) {
          rows.push({
            kind: "subtotal",
            label: getSectionTotalLabel(sec, sIdx),
            amount: sec.subtotal,
          });
          emittedSecTotals++;
        }
      });

      if (emittedSecTotals === 0) {
        rows.push({
          kind: "subtotal",
          label: t.total_label_before_tax || "TOTAL",
          amount: q.subtotal_before_tax,
        });
        return { rows, showBeforeTaxInSummary: false, mode, specLevel };
      }
      return {
        rows,
        showBeforeTaxInSummary: hasMultipleSections || emittedSecTotals > 1,
        mode,
        specLevel,
      };
    }

    // Mặc định: mode === 'itemized' (Mã 08 & Mã 16: chi tiết giá từng thiết bị + luôn hiện Total từng hệ/khu vực trước khi sang khu vực tiếp theo)
    let emittedSecTotals = 0;
    sections.forEach((sec, sIdx) => {
      const activeAll = (sec.items || []).filter((it) => it.included !== false);
      const activeReal = activeAll.filter((it) => !isSystemHeaderItem(it));
      if (activeReal.length === 0) return;

      if (sec.title && sec.title.trim()) {
        rows.push({ kind: "sec_header", title: sec.title });
      }

      const subBlocks = splitSectionIntoSubBlocks(activeAll).filter(
        (b) => b.header || b.items.some((x) => x.included !== false),
      );
      const showPerSubBlockTotal =
        subBlocks.length >= 2 && subBlocks.some((b) => Boolean(b.header));

      subBlocks.forEach((blk, bIdx) => {
        if (blk.header) {
          if (blk.headerIsPriced && hasItemPricing(blk.header)) {
            pushPricedHeaderItemRow(blk.header, false);
          } else {
            rows.push({
              kind: "system_header",
              stt: String(blk.header.stt || "").trim(),
              title:
                `${blk.header.name_jp ? blk.header.name_jp + " " : ""}${blk.header.name_vi || ""}`.trim(),
            });
          }
        }
        const blkSubItems = blk.items.filter((x) => x.included !== false);
        blkSubItems.forEach((it) => {
          rows.push({
            kind: "item",
            stt: it.stt || "",
            title: `${it.name_jp ? it.name_jp + " " : ""}${it.name_vi || ""}`,
            unit: it.unit || "",
            qty: it.quantity || 1,
            unitPrice: it.unit_price,
            totalPrice: it.total_price,
            remark: it.remark || "",
            hidePrices: false,
            rowClass: "",
          });
          pushItemDetailLines(it, 1);
        });
        const blkPriced = getBlockPricedItems(blk);
        if (showPerSubBlockTotal && blkPriced.length > 0) {
          const blkTotal = blkPriced.reduce(
            (sum, x) => sum + Number(x.total_price || 0),
            0,
          );
          rows.push({
            kind: "subtotal",
            label: getSubBlockTotalLabel(blk, bIdx),
            amount: blkTotal,
            isSubSystem: true,
          });
        }
      });

      if (hasMultipleSections || sec.showSubtotal || showPerSubBlockTotal) {
        rows.push({
          kind: "subtotal",
          label: getSectionTotalLabel(sec, sIdx),
          amount: sec.subtotal,
        });
        emittedSecTotals++;
      }
    });

    if (emittedSecTotals === 0) {
      rows.push({
        kind: "subtotal",
        label: t.total_label_before_tax || "TOTAL",
        amount: q.subtotal_before_tax,
      });
      return { rows, showBeforeTaxInSummary: false, mode, specLevel };
    }
    return {
      rows,
      showBeforeTaxInSummary: emittedSecTotals > 1,
      mode,
      specLevel,
    };
  }

  function renderPrintView() {
    const container = document.getElementById("view-print");
    if (!container) return;
    if (!state.activeQuote) {
      container.innerHTML = `<div class="card"><p>Chưa có báo giá nào được chọn.</p></div>`;
      return;
    }

    recalcActiveQuoteTotals();
    const q = state.activeQuote;
    const t = q.terms || {};
    const tpl = state.printTemplate || "executive";
    const expState = getQuoteExportState(q);
    const stampInfo = getQuoteStampAndSigner(q);
    // Mã 22(1): Báo giá căn bản tuyệt đối KHÔNG có watermark
    const showWatermark = expState.isBasic
      ? false
      : state.printWatermark !== false;
    const wmOpacity = Number(state.printWatermarkOpacity || 0.1);
    const wmSize = Number(state.printWatermarkSize || 490);

    const rendered = buildRenderedQuoteRows(q);
    let tableRowsHtml = "";
    rendered.rows.forEach((r) => {
      if (r.kind === "sec_header") {
        tableRowsHtml += `
          <tr class="sec-header-row">
            <td colspan="7">${esc(r.title)}</td>
          </tr>
        `;
      } else if (r.kind === "system_header") {
        tableRowsHtml += `
          <tr class="system-header-row">
            <td style="text-align:center;font-weight:700;">${esc(r.stt || "")}</td>
            <td colspan="6" style="font-weight:700;">${esc(r.title || "")}</td>
          </tr>
        `;
      } else if (r.kind === "item") {
        const bandCls = r.band === "even" ? "item-band-even" : "item-band-odd";
        const detailStateCls = r.hasDetails ? "has-details" : "single-item-row";
        tableRowsHtml += `
          <tr class="${esc(r.rowClass || "")} item-main-row ${bandCls} ${detailStateCls}">
            <td style="text-align:center;font-weight:600;">${esc(r.stt)}</td>
            <td><strong>${esc(r.title)}</strong></td>
            <td style="text-align:center;">${esc(r.unit)}</td>
            <td style="text-align:center;">${esc(r.qty)}</td>
            <td style="text-align:right;">${r.hidePrices ? "" : fmtPdfNum(r.unitPrice)}</td>
            <td style="text-align:right;font-weight:600;">${r.hidePrices ? "" : fmtPdfNum(r.totalPrice)}</td>
            <td style="text-align:center;font-weight:700;">${esc(r.remark || "")}</td>
          </tr>
        `;
      } else if (r.kind === "spec_line") {
        const padPx = r.indentLevel >= 2 ? 28 : 18;
        const bandCls = r.band === "even" ? "item-band-even" : "item-band-odd";
        const lastCls = r.isLastDetail ? "last-detail-row" : "";
        tableRowsHtml += `
          <tr class="item-detail-row item-spec-row ${bandCls} ${lastCls}">
            <td></td>
            <td style="padding-left:${padPx}px;font-size:9pt;color:#475569;">${esc(r.text)}</td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
        `;
      } else if (r.kind === "sub_line") {
        const padPx = r.indentLevel >= 2 ? 26 : 10;
        const bandCls = r.band === "even" ? "item-band-even" : "item-band-odd";
        const lastCls = r.isLastDetail ? "last-detail-row" : "";
        tableRowsHtml += `
          <tr class="item-detail-row item-sub-row ${bandCls} ${lastCls}">
            <td></td>
            <td style="padding-left:${padPx}px;font-size:9pt;color:#334155;">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <span>${esc(r.text)}</span>
                ${r.rightText ? `<span style="white-space:nowrap;">${esc(r.rightText)}</span>` : ""}
              </div>
            </td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
            <td style="text-align:center;font-weight:700;font-size:8.5pt;">${esc(r.remark || "")}</td>
          </tr>
        `;
      } else if (r.kind === "subtotal") {
        tableRowsHtml += `
          <tr class="subtotal-row ${r.isSubSystem ? "sub-system-total-row" : ""}">
            <td colspan="5">${esc(r.label || "TOTAL")}</td>
            <td style="text-align:right;">${fmtPdfNum(r.amount)}</td>
            <td></td>
          </tr>
        `;
      }
    });

    const anySecSubtotal = rendered.showBeforeTaxInSummary;

    const itemsTableHtml = `
      <table class="kkvn-items-table">
        <thead>
          <tr>
            <th style="width:40px">番号<br>STT</th>
            <th>明細<br>Chi Tiết</th>
            <th style="width:58px">単位<br>Đơn Vị</th>
            <th style="width:36px">数<br>SL</th>
            <th style="width:98px">単価<br>Đơn giá</th>
            <th style="width:106px">金額(VND)<br>Thành Tiền</th>
            <th style="width:92px">備考<br>Ghi Chú</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
        </tbody>
      </table>
    `;

    const activeTplObj =
      PRINT_TEMPLATES.find((x) => x.id === tpl) || PRINT_TEMPLATES[0];
    const footerHtml = buildFooterNotesAndSignHtml(
      q,
      t,
      stampInfo,
      activeTplObj.footerStyle || "classic",
    );

    const watermarkLayerHtml = showWatermark
      ? `
      <div class="kkvn-watermark-layer" aria-hidden="true">
        <img id="sheetWatermarkImg"
             src="${state.watermarkDataUrlCache[String(wmOpacity.toFixed(3))] || "/assets/kkvn_logo.jpg"}"
             alt=""
             class="kkvn-watermark-img"
             style="width:${wmSize}px; ${state.watermarkDataUrlCache[String(wmOpacity.toFixed(3))] ? "opacity:1;" : `opacity:${wmOpacity}; mix-blend-mode:multiply;`}">
      </div>
    `
      : "";

    let sheetBodyHtml = "";

    if (activeTplObj.group === "calm") {
      const calmLayout = activeTplObj.calmLayout || "framed-double";
      const calmSummaryHtml = `
        <div class="calm-summary-wrap">
          <table class="calm-summary-table">
            ${
              anySecSubtotal
                ? `
              <tr>
                <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
              </tr>
            `
                : ""
            }
            <tr>
              <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
              <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
            </tr>
            <tr class="grand-row">
              <td>TỔNG CỘNG (After TAX)</td>
              <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
            </tr>
          </table>
        </div>
      `;

      const calmProjectHtml = `
        <div class="calm-project-band">
          <div class="kkvn-meta-row"><span style="min-width:142px;color:var(--calm-muted);">プロジェクト Dự Án :</span><strong style="color:var(--calm-ink);">${esc(q.project_name || "")}</strong></div>
          <div class="kkvn-meta-row"><span style="min-width:142px;color:var(--calm-muted);">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
          <div class="kkvn-meta-row"><span style="min-width:142px;color:var(--calm-muted);">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
        </div>
      `;

      if (calmLayout === "framed-double") {
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-double-rule"></div>
            <div class="calm-header-framed">
              <div>
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img">
                <div class="calm-company-mini">KYOWA KAKO VIET NAM CO., LTD</div>
              </div>
              <div style="text-align:center;">
                <h1 class="calm-doc-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
                <div class="calm-doc-sub">QUOTATION · PROPOSAL</div>
              </div>
              <div class="calm-meta-box">
                <div><span style="color:var(--calm-muted);">Số / No.:</span> <strong>${esc(q.quote_number)}</strong></div>
                <div><span style="color:var(--calm-muted);">Ngày:</span> <strong>${esc(formatDateDMY(q.quote_date))}</strong></div>
                <div><span style="color:var(--calm-muted);">Rev:</span> <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
              </div>
            </div>

            <div class="calm-party-split">
              <div class="calm-party-col">
                <div class="calm-kicker">Kính gửi / Customer</div>
                <div class="calm-party-name cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div class="calm-party-col right">
                <div class="calm-kicker">Đơn vị báo giá / Supplier</div>
                <div class="calm-party-name">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </div>
            </div>

            ${calmProjectHtml}
            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      } else if (calmLayout === "ledger-clean") {
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-header-ledger">
              <div style="display:flex;align-items:center;gap:12px;">
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img">
                <div>
                  <h1 class="calm-doc-title" style="font-size:15.5pt;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
                  <div class="calm-company-mini" style="margin-top:1px;">KYOWA KAKO VIET NAM CO., LTD · QUOTATION</div>
                </div>
              </div>
              <div class="calm-meta-box">
                <div><span style="color:var(--calm-muted);">Số BG:</span> <strong>${esc(q.quote_number)}</strong></div>
                <div><span style="color:var(--calm-muted);">Ngày lập:</span> <strong>${esc(formatDateDMY(q.quote_date))}</strong> · Rev <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
              </div>
            </div>

            <div class="calm-party-cards">
              <div class="calm-party-card cust">
                <div class="calm-kicker">Kính gửi / Customer</div>
                <div class="calm-party-name cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div class="calm-party-card">
                <div class="calm-kicker">Nhà cung cấp / Supplier</div>
                <div class="calm-party-name">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </div>
            </div>

            ${calmProjectHtml}
            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      } else if (calmLayout === "classic-serene") {
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-header-serene">
              <div>
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img">
                <div style="font-size:9pt;font-weight:700;color:var(--calm-primary);margin-top:3px;">${formatQuoteNumberSplit(q.quote_number)}</div>
              </div>
              <div style="text-align:center;">
                <h1 class="calm-doc-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              </div>
              <div style="text-align:right;font-size:9.5pt;color:var(--calm-ink);font-weight:700;">
                <div>${esc(formatDateDMY(q.quote_date))}</div>
                <div style="font-size:8pt;font-weight:400;color:var(--calm-muted);margin-top:2px;">Rev ${String(q.revision || 1).padStart(2, "0")}</div>
              </div>
            </div>

            <div class="calm-party-serene">
              <div>
                <div class="calm-serene-title cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div>
                <div class="calm-serene-title">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </div>
            </div>

            ${calmProjectHtml}
            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      } else if (calmLayout === "letterhead-classic") {
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-letterhead-strip">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img">
              <div class="calm-letterhead-addr">
                <div><strong>KYOWA KAKO VIET NAM CO., LTD</strong></div>
                <div>${esc(q.kkvn_address || "")}</div>
                <div>承認者: ${esc(q.approver_name)} (${esc(q.approver_phone)}) &nbsp;|&nbsp; 担当者: ${esc(q.pic_name)} (${esc(q.pic_phone)})</div>
              </div>
            </div>

            <div class="calm-title-band">
              <div>
                <h1 class="calm-doc-title" style="font-size:16pt;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              </div>
              <div style="text-align:right;font-size:9pt;color:var(--calm-ink);">
                Số / No.: <strong>${esc(q.quote_number)}</strong> &nbsp;·&nbsp; Ngày: <strong>${esc(formatDateDMY(q.quote_date))}</strong> &nbsp;·&nbsp; Rev <strong>${String(q.revision || 1).padStart(2, "0")}</strong>
              </div>
            </div>

            <div class="calm-party-split">
              <div class="calm-party-col">
                <div class="calm-kicker">Kính gửi / Customer</div>
                <div class="calm-party-name cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div class="calm-party-col right">
                <div class="calm-kicker">Thông tin Dự án / Project</div>
                <div class="calm-party-name">${esc(q.project_name || "—")}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">設置先 Nơi lắp đặt</span><span class="kkvn-info-val">${esc(q.install_location || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">納期 Thời gian giao</span><span class="kkvn-info-val"><strong>${esc(q.lead_time_days || 180)}</strong> 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
              </div>
            </div>

            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      } else if (calmLayout === "centered-japanese") {
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-header-centered-jp">
              <div class="calm-jp-toprow">
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img" style="height:34px;">
                <span>Số / No.: <strong style="color:var(--calm-ink);">${esc(q.quote_number)}</strong> &nbsp;|&nbsp; Ngày / Date: <strong style="color:var(--calm-ink);">${esc(formatDateDMY(q.quote_date))}</strong></span>
              </div>
              <div class="calm-title-flanked">
                <h1 class="calm-doc-title" style="font-size:17pt;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              </div>
              <div class="calm-doc-sub">KYOWA KAKO VIET NAM CO., LTD · OFFICIAL QUOTATION</div>
            </div>

            <div class="calm-party-serene">
              <div>
                <div class="calm-serene-title cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div>
                <div class="calm-serene-title">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </div>
            </div>

            ${calmProjectHtml}
            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      } else {
        // airy-minimal
        sheetBodyHtml = `
          <div class="kkvn-sheet-content">
            <div class="calm-thin-rule"></div>
            <div class="calm-header-framed" style="border-bottom-style:dashed;">
              <div>
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="calm-logo-img">
                <div class="calm-company-mini">KYOWA KAKO VIET NAM</div>
              </div>
              <div style="text-align:center;">
                <h1 class="calm-doc-title" style="letter-spacing:1.2px;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
                <div class="calm-doc-sub">OFFICIAL QUOTATION</div>
              </div>
              <div style="text-align:right;font-size:9pt;line-height:1.5;">
                <div><span style="color:var(--calm-muted);">No.:</span> <strong style="color:var(--calm-ink);">${esc(q.quote_number)}</strong></div>
                <div><span style="color:var(--calm-muted);">Date:</span> <strong>${esc(formatDateDMY(q.quote_date))}</strong></div>
              </div>
            </div>

            <div class="calm-party-cards">
              <div class="calm-party-card cust" style="border-top:1px solid var(--calm-border);border-left:3px solid var(--calm-cust);">
                <div class="calm-kicker">Kính gửi / Customer</div>
                <div class="calm-party-name cust">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </div>
              <div class="calm-party-card" style="border-top:1px solid var(--calm-border);border-left:3px solid var(--calm-primary);">
                <div class="calm-kicker">Đơn vị lập báo giá / Supplier</div>
                <div class="calm-party-name">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:var(--calm-muted);">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </div>
            </div>

            ${calmProjectHtml}
            ${itemsTableHtml}
            ${calmSummaryHtml}
            ${footerHtml}
          </div>
        `;
      }
    } else if (tpl === "executive") {
      sheetBodyHtml = `
        <div class="exec-top-accent"></div>
        <div class="kkvn-sheet-content">
          <div class="exec-header-grid">
            <div class="exec-brand-col">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="exec-logo-img">
              <div class="exec-company-sub">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
            <div class="exec-title-col">
              <h1 class="exec-doc-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              <div class="exec-doc-sub">QUOTATION · PROPOSAL</div>
            </div>
            <div class="exec-meta-box">
              <div><span style="color:#64748b;">Số / No.:</span> <strong style="color:#1f3864;">${esc(q.quote_number)}</strong></div>
              <div><span style="color:#64748b;">Ngày / Date:</span> <strong style="color:#b91c1c;">${esc(formatDateDMY(q.quote_date))}</strong></div>
              <div><span style="color:#64748b;">Rev:</span> <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
            </div>
          </div>

          <div class="exec-party-grid">
            <div class="exec-party-card cust">
              <div class="exec-party-kicker">Kính gửi / Customer</div>
              <div class="exec-party-name">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="exec-party-card comp">
              <div class="exec-party-kicker">Đơn vị báo giá / Supplier</div>
              <div class="exec-party-name">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="exec-project-strip">
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">プロジェクト Dự Án :</span><strong style="color:#1f3864;">${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="exec-summary-wrap">
            <table class="exec-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>TỔNG CỘNG (After TAX)</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "kyowa-green") {
      sheetBodyHtml = `
        <div class="green-top-bar"></div>
        <div class="kkvn-sheet-content">
          <div class="green-header">
            <div>
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:42px;object-fit:contain;">
              <div style="font-size:8.5pt;font-weight:700;color:#2e7d32;margin-top:2px;">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
            <div style="text-align:right;">
              <h1 class="green-doc-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              <div class="green-quote-pill">
                No: ${esc(q.quote_number)} &nbsp;|&nbsp; Ngày: ${esc(formatDateDMY(q.quote_date))}
              </div>
            </div>
          </div>

          <div class="green-party-split">
            <div class="green-party-col">
              <div class="green-section-tag">Kính gửi / Customer</div>
              <div style="font-size:10.5pt;font-weight:800;color:#b91c1c;margin-bottom:4px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="green-party-col right-col">
              <div class="green-section-tag">Nhà cung cấp / Kyowa Kako</div>
              <div style="font-size:10.5pt;font-weight:800;color:#1b5e20;margin-bottom:4px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="kkvn-meta-lines" style="padding:4px 8px;border-left:3px solid #2e7d32;background:rgba(240,253,244,0.65);border-radius:0 4px 4px 0;">
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#166534;font-weight:600;">プロジェクト Dự Án :</span><strong>${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#166534;font-weight:600;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#166534;font-weight:600;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="green-summary-bar">
            <table class="green-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "japanese-jis") {
      sheetBodyHtml = `
        <div class="jis-outer-frame">
          <div class="kkvn-sheet-content">
            <div class="jis-meta-top">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:34px;object-fit:contain;">
              <div style="text-align:right;line-height:1.4;">
                <div>見積番号 / No.: <strong>${formatQuoteNumberSplit(q.quote_number)}</strong></div>
                <div>見積日 / Date: <strong style="color:#991b1b;">${esc(formatDateDMY(q.quote_date))}</strong></div>
              </div>
            </div>

            <div class="jis-title-banner">
              <h1 class="jis-title-text">${esc(q.doc_title || "御見積書 · BÁO GIÁ")}</h1>
            </div>

            <div class="jis-party-row">
              <div class="jis-cust-col">
                <div class="jis-cust-heading">
                  <span>${esc(q.customer_name)}</span>
                  <span style="font-size:10pt;color:#111827;">御中</span>
                </div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">住所 Địa chỉ:</span><span class="kkvn-info-val">${esc(q.customer_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">電話番号 Điện thoại:</span><span class="kkvn-info-val">${esc(q.customer_phone || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">連絡先 Liên hệ:</span><span class="kkvn-info-val">${esc(q.customer_contact || "")}</span></div>
                <div style="margin-top:5px;padding-top:4px;border-top:1px dashed #9ca3af;font-size:9pt;">
                  <div><strong>プロジェクト Dự Án:</strong> ${esc(q.project_name || "")}</div>
                  <div><strong>設置先 Nơi lắp đặt:</strong> ${esc(q.install_location || "")}</div>
                  <div><strong>納期 Thời gian đặt hàng:</strong> <strong>${esc(q.lead_time_days || 180)}</strong> 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</div>
                </div>
              </div>
              <div class="jis-comp-col">
                <div style="font-size:10.5pt;font-weight:700;color:#1f3864;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
                <div style="font-size:8.8pt;margin-bottom:3px;">住所: ${esc(q.kkvn_address || "")}</div>
                <div style="font-size:9pt;margin-bottom:2px;">承認者 Người duyệt: <strong><em>${esc(q.approver_name)}</em></strong> (${esc(q.approver_phone)})</div>
                <div style="font-size:9pt;">担当者 Người đảm trách: <strong><em>${esc(q.pic_name)}</em></strong> (${esc(q.pic_phone)})</div>
              </div>
            </div>

            <div class="jis-total-highlight">
              <span class="jis-total-label">御見積金額 &nbsp; Tổng Giá Trị Báo Giá (Đã gồm VAT ${Number(q.vat_percent || 0)}%):</span>
              <span class="jis-total-amount">${fmtPdfNum(q.total_after_tax)} VND</span>
            </div>

            ${itemsTableHtml}

            <table class="kkvn-summary-block" style="margin-top:4px;">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td style="width:95px"></td>
                  <td>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</td>
                  <td style="width:110px;text-align:right;">${fmtPdfNum(q.subtotal_before_tax)}</td>
                  <td style="width:92px"></td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td style="width:95px"></td>
                <td>TAX VAT &nbsp;&nbsp;&nbsp; ${Number(q.vat_percent || 0)}%</td>
                <td style="width:110px;text-align:right;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) : "-"}</td>
                <td style="width:92px"></td>
              </tr>
              <tr>
                <td style="width:95px"></td>
                <td style="border-top:1.5px solid #111827;">Total - After TAX</td>
                <td style="width:110px;text-align:right;font-size:10.5pt;border-top:1.5px solid #111827;">${fmtPdfNum(q.total_after_tax)}</td>
                <td style="width:92px"></td>
              </tr>
            </table>

            ${footerHtml}
          </div>
        </div>
      `;
    } else if (tpl === "luxury-gold") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="lux-banner">
            <div>
              <div class="lux-logo-pill">
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:34px;display:block;object-fit:contain;">
              </div>
              <div style="font-size:7.8pt;letter-spacing:0.6px;color:#e2e8f0;margin-top:4px;">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
            <div style="flex:1;">
              <h1 class="lux-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              <div class="lux-subtitle">OFFICIAL PROJECT PROPOSAL</div>
            </div>
            <div class="lux-meta-pill">
              <div>No.: <strong style="color:#f8e3a3;">${esc(q.quote_number)}</strong></div>
              <div>Date: <strong>${esc(formatDateDMY(q.quote_date))}</strong></div>
              <div>Rev: <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
            </div>
          </div>

          <div class="lux-party-grid">
            <div class="lux-party-box">
              <div style="font-size:7.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#b48a3e;margin-bottom:2px;">Kính gửi / Valued Client</div>
              <div style="font-size:10.8pt;font-weight:700;color:#991b1b;margin-bottom:4px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="lux-party-box">
              <div style="font-size:7.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#b48a3e;margin-bottom:2px;">Nhà cung cấp / Supplier</div>
              <div style="font-size:10.8pt;font-weight:700;color:#0f172a;margin-bottom:4px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="lux-project-bar">
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">プロジェクト Dự Án :</span><strong style="color:#0f172a;">${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#475569;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="lux-summary-wrap">
            <table class="lux-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>TỔNG CỘNG (After TAX)</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "crimson-fdi") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="crim-header">
            <div style="display:flex;align-items:center;gap:14px;">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:40px;object-fit:contain;">
              <div>
                <h1 class="crim-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
                <div style="font-size:8.2pt;font-weight:700;color:#4b5563;letter-spacing:0.6px;">KYOWA KAKO VIET NAM CO., LTD</div>
              </div>
            </div>
            <div class="crim-right-card">
              <div>Số BG / No.: <strong style="color:#fca5a5;">${esc(q.quote_number)}</strong></div>
              <div>Ngày / Date: <strong>${esc(formatDateDMY(q.quote_date))}</strong></div>
            </div>
          </div>

          <div class="crim-party-row">
            <div class="crim-party-box">
              <div style="font-size:7.5pt;font-weight:800;color:#991b1b;text-transform:uppercase;margin-bottom:2px;">Khách hàng / Customer</div>
              <div style="font-size:10.5pt;font-weight:800;color:#111827;margin-bottom:3px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="crim-party-box comp">
              <div style="font-size:7.5pt;font-weight:800;color:#1f2937;text-transform:uppercase;margin-bottom:2px;">Đơn vị cung cấp / Supplier</div>
              <div style="font-size:10.5pt;font-weight:800;color:#1f2937;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#6b7280;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="crim-meta-3col">
            <div class="crim-meta-cell">
              <strong>プロジェクト Dự Án</strong>
              <span>${esc(q.project_name || "—")}</span>
            </div>
            <div class="crim-meta-cell">
              <strong>設置先 Nơi lắp đặt</strong>
              <span>${esc(q.install_location || "—")}</span>
            </div>
            <div class="crim-meta-cell">
              <strong>納期 Thời gian đặt hàng</strong>
              <span><b>${esc(q.lead_time_days || 180)}</b> 日間 ${esc(q.lead_time_note || "Ngày")}</span>
            </div>
          </div>

          ${itemsTableHtml}

          <div class="crim-summary-wrap">
            <table class="crim-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "tech-blueprint") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <table class="tech-title-block">
            <tr>
              <td style="width:24%;text-align:center;">
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:36px;object-fit:contain;">
              </td>
              <td style="width:48%;text-align:center;">
                <span class="tech-kicker">ENGINEERING &amp; ENVIRONMENTAL EQUIPMENT QUOTATION</span>
                <div style="font-size:17pt;font-weight:800;color:#0c4a6e;letter-spacing:0.6px;line-height:1.15;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</div>
              </td>
              <td style="width:28%;font-size:8.5pt;line-height:1.45;">
                <div><span style="color:#0369a1;font-weight:700;">DOC NO.:</span> <strong>${esc(q.quote_number)}</strong></div>
                <div><span style="color:#0369a1;font-weight:700;">DATE:</span> <strong style="color:#b91c1c;">${esc(formatDateDMY(q.quote_date))}</strong></div>
                <div><span style="color:#0369a1;font-weight:700;">REV:</span> <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
              </td>
            </tr>
          </table>

          <table class="tech-spec-table">
            <tr>
              <td class="lbl-cell">KHÁCH HÀNG<br>CUSTOMER</td>
              <td style="width:32%;">
                <strong style="color:#b91c1c;font-size:9.8pt;">${esc(q.customer_name)}</strong><br>
                <span>住所: ${esc(q.customer_address || "—")}</span><br>
                <span>TEL: ${esc(q.customer_phone || "—")} · ATTN: ${esc(q.customer_contact || "—")}</span>
              </td>
              <td class="lbl-cell">NHÀ CUNG CẤP<br>SUPPLIER</td>
              <td style="width:32%;">
                <strong style="color:#0c4a6e;font-size:9.8pt;">KYOWA KAKO VIET NAM CO., LTD</strong><br>
                <span>住所: ${esc(q.kkvn_address || "")}</span><br>
                <span>承認者: <b>${esc(q.approver_name)}</b> (${esc(q.approver_phone)})</span><br>
                <span>担当者: <b>${esc(q.pic_name)}</b> (${esc(q.pic_phone)})</span>
              </td>
            </tr>
            <tr>
              <td class="lbl-cell">プロジェクト DỰ ÁN</td>
              <td><strong>${esc(q.project_name || "—")}</strong></td>
              <td class="lbl-cell">設置先 / 納期</td>
              <td>${esc(q.install_location || "—")} · <strong>${esc(q.lead_time_days || 180)}</strong> 日間 ${esc(q.lead_time_note || "Ngày")}</td>
            </tr>
          </table>

          ${itemsTableHtml}

          <div class="tech-summary-wrap">
            <table class="tech-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>TOTAL - AFTER TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "minimal-mono") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="mono-header">
            <div>
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:36px;object-fit:contain;margin-bottom:4px;">
              <h1 class="mono-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
            </div>
            <div style="text-align:right;font-size:9.5pt;line-height:1.5;">
              <div>Số báo giá / No.: <strong>${esc(q.quote_number)}</strong></div>
              <div>Ngày lập / Date: <strong>${esc(formatDateDMY(q.quote_date))}</strong></div>
              <div style="font-size:8.5pt;color:#6b7280;">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
          </div>

          <div class="mono-party-grid">
            <div>
              <div class="mono-label-cap">To / Khách Hàng</div>
              <div style="font-size:10.5pt;font-weight:800;margin-bottom:3px;">${esc(q.customer_name)}</div>
              <div>Địa chỉ: ${esc(q.customer_address || "—")}</div>
              <div>Điện thoại: ${esc(q.customer_phone || "—")} · Liên hệ: ${esc(q.customer_contact || "—")}</div>
            </div>
            <div>
              <div class="mono-label-cap">From / Kyowa Kako Vietnam</div>
              <div style="font-size:10.5pt;font-weight:800;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div>Địa chỉ: ${esc(q.kkvn_address || "")}</div>
              <div>Người duyệt: <strong>${esc(q.approver_name)}</strong> (${esc(q.approver_phone)})</div>
              <div>Đảm trách: <strong>${esc(q.pic_name)}</strong> (${esc(q.pic_phone)})</div>
            </div>
          </div>

          <div class="kkvn-meta-lines" style="margin-bottom:8px;">
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#4b5563;">プロジェクト Dự Án :</span><strong>${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#4b5563;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#4b5563;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="mono-summary-wrap">
            <table class="mono-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "emerald-teal") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="teal-banner">
            <div style="display:flex;align-items:center;gap:12px;">
              <div class="teal-logo-box">
                <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:34px;display:block;object-fit:contain;">
              </div>
              <div>
                <div style="font-size:17pt;font-weight:800;letter-spacing:0.6px;line-height:1.1;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</div>
                <div style="font-size:8pt;opacity:0.9;margin-top:2px;">KYOWA KAKO VIET NAM CO., LTD</div>
              </div>
            </div>
            <div class="teal-badge">
              <div>Số / No.: <strong style="color:#0f766e;">${esc(q.quote_number)}</strong></div>
              <div>Ngày / Date: <strong style="color:#b91c1c;">${esc(formatDateDMY(q.quote_date))}</strong></div>
            </div>
          </div>

          <div class="teal-party-grid">
            <div class="teal-card">
              <div style="font-size:7.5pt;font-weight:800;color:#0f766e;text-transform:uppercase;margin-bottom:2px;">Khách hàng / Customer</div>
              <div style="font-size:10.5pt;font-weight:800;color:#b91c1c;margin-bottom:3px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="teal-card">
              <div style="font-size:7.5pt;font-weight:800;color:#0f766e;text-transform:uppercase;margin-bottom:2px;">Nhà cung cấp / Supplier</div>
              <div style="font-size:10.5pt;font-weight:800;color:#134e4a;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="teal-project-bar">
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#0f766e;font-weight:600;">プロジェクト Dự Án :</span><strong style="color:#0f172a;">${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#0f766e;font-weight:600;">設置先 Nơi lắp đặt :</span><span style="color:#0f172a;">${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#0f766e;font-weight:600;">納期 Thời gian đặt hàng :</span><span style="color:#0f172a;"><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="teal-summary-wrap">
            <table class="teal-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "royal-indigo") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="ind-header">
            <div>
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:38px;object-fit:contain;">
              <div style="font-size:8.2pt;font-weight:700;color:#312e81;margin-top:2px;">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
            <div class="ind-title-badge">
              <div style="font-size:17pt;font-weight:800;letter-spacing:0.8px;line-height:1.1;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</div>
              <div style="font-size:7.8pt;letter-spacing:1.2px;color:#c7d2fe;margin-top:2px;">COMMERCIAL QUOTATION</div>
            </div>
            <div style="text-align:right;font-size:9pt;line-height:1.45;">
              <div>No.: <strong style="color:#312e81;">${esc(q.quote_number)}</strong></div>
              <div>Date: <strong style="color:#be123c;">${esc(formatDateDMY(q.quote_date))}</strong></div>
              <div>Rev: <strong>${String(q.revision || 1).padStart(2, "0")}</strong></div>
            </div>
          </div>

          <div class="ind-party-grid">
            <div class="ind-party-card cust">
              <div style="font-size:7.5pt;font-weight:800;color:#be123c;text-transform:uppercase;margin-bottom:2px;">Khách hàng / Client</div>
              <div style="font-size:10.5pt;font-weight:800;color:#881337;margin-bottom:3px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="ind-party-card">
              <div style="font-size:7.5pt;font-weight:800;color:#312e81;text-transform:uppercase;margin-bottom:2px;">Đơn vị báo giá / Contractor</div>
              <div style="font-size:10.5pt;font-weight:800;color:#1e1b4b;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#475569;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="kkvn-meta-lines" style="padding:5px 9px;background:rgba(238,242,255,0.55);border-radius:5px;border:1px solid #c7d2fe;">
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#312e81;font-weight:600;">プロジェクト Dự Án :</span><strong>${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#312e81;font-weight:600;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:140px;color:#312e81;font-weight:600;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="ind-summary-wrap">
            <table class="ind-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "bronze-heritage") {
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="brz-header">
            <div style="text-align:left;">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:35px;object-fit:contain;">
              <div style="font-size:9.5pt;font-weight:700;color:#78350f;margin-top:2px;">${formatQuoteNumberSplit(q.quote_number)}</div>
            </div>
            <div>
              <h1 class="brz-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
              <div style="font-size:8pt;letter-spacing:1.2px;color:#92400e;">KYOWA KAKO VIET NAM CO., LTD</div>
            </div>
            <div style="text-align:right;font-size:10pt;font-weight:700;color:#991b1b;">
              ${esc(formatDateDMY(q.quote_date))}
            </div>
          </div>

          <table class="brz-party-table">
            <tr>
              <td>
                <div style="font-size:10.5pt;font-weight:700;color:#991b1b;border-bottom:1px solid #d6d3d1;padding-bottom:2px;margin-bottom:4px;">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
              </td>
              <td>
                <div style="font-size:10.5pt;font-weight:700;color:#78350f;border-bottom:1px solid #d6d3d1;padding-bottom:2px;margin-bottom:4px;">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
                <div class="kkvn-info-line"><span class="kkvn-info-label">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
              </td>
            </tr>
          </table>

          <div class="kkvn-meta-lines">
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#78350f;font-weight:700;">プロジェクト Dự Án :</span><strong>${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#78350f;font-weight:700;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#78350f;font-weight:700;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="brz-summary-wrap">
            <table class="brz-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else if (tpl === "slate-sidebar") {
      sheetBodyHtml = `
        <div class="side-accent-rail"></div>
        <div class="kkvn-sheet-content">
          <div class="side-header">
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" style="height:38px;object-fit:contain;">
              <div>
                <div style="font-size:19pt;font-weight:800;color:#0f172a;line-height:1.1;">${esc(q.doc_title || "御見積 BÁO GIÁ")}</div>
                <div style="font-size:8pt;font-weight:700;color:#059669;letter-spacing:0.8px;">KYOWA KAKO VIET NAM CO., LTD</div>
              </div>
            </div>
            <div style="text-align:right;font-size:9pt;line-height:1.45;">
              <div>No.: <strong style="color:#0f172a;">${esc(q.quote_number)}</strong></div>
              <div>Date: <strong style="color:#059669;">${esc(formatDateDMY(q.quote_date))}</strong></div>
            </div>
          </div>

          <div class="side-party-grid">
            <div class="side-party-card cust">
              <div style="font-size:7.5pt;font-weight:800;color:#64748b;text-transform:uppercase;margin-bottom:2px;">Khách hàng / Customer</div>
              <div style="font-size:10.5pt;font-weight:800;color:#b91c1c;margin-bottom:3px;">${esc(q.customer_name)}</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.customer_address || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">電話番号 Điện thoại</span><span class="kkvn-info-val">${esc(q.customer_phone || "—")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">連絡先 Liên hệ</span><span class="kkvn-info-val">${esc(q.customer_contact || "—")}</span></div>
            </div>
            <div class="side-party-card">
              <div style="font-size:7.5pt;font-weight:800;color:#059669;text-transform:uppercase;margin-bottom:2px;">Nhà cung cấp / Supplier</div>
              <div style="font-size:10.5pt;font-weight:800;color:#0f172a;margin-bottom:3px;">KYOWA KAKO VIET NAM CO., LTD</div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">住所 Địa chỉ</span><span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">承認者 Người duyệt</span><span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span></div>
              <div class="kkvn-info-line"><span class="kkvn-info-label" style="color:#64748b;">担当者 Đảm trách</span><span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span></div>
            </div>
          </div>

          <div class="kkvn-meta-lines" style="padding:4px 8px;border-left:3px solid #059669;background:rgba(248,250,252,0.72);">
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#475569;">プロジェクト Dự Án :</span><strong>${esc(q.project_name || "")}</strong></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#475569;">設置先 Nơi lắp đặt :</span><span>${esc(q.install_location || "")}</span></div>
            <div class="kkvn-meta-row"><span style="min-width:135px;color:#475569;">納期 Thời gian đặt hàng :</span><span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span></div>
          </div>

          ${itemsTableHtml}

          <div class="side-summary-wrap">
            <table class="side-summary-table">
              ${
                anySecSubtotal
                  ? `
                <tr>
                  <td><strong>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</strong></td>
                  <td style="text-align:right;font-weight:700;">${fmtPdfNum(q.subtotal_before_tax)} VND</td>
                </tr>
              `
                  : ""
              }
              <tr>
                <td><strong>TAX VAT (${Number(q.vat_percent || 0)}%)</strong></td>
                <td style="text-align:right;font-weight:700;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) + " VND" : "-"}</td>
              </tr>
              <tr class="grand-row">
                <td>Total - After TAX</td>
                <td style="text-align:right;">${fmtPdfNum(q.total_after_tax)} VND</td>
              </tr>
            </table>
          </div>

          ${footerHtml}
        </div>
      `;
    } else {
      // Template 4: Classic KKVN Refined
      sheetBodyHtml = `
        <div class="kkvn-sheet-content">
          <div class="kkvn-top-bar">
            <div class="kkvn-logo-block">
              <img src="/assets/kkvn_logo.jpg" alt="KKVN" class="kkvn-logo-img">
              <div class="kkvn-quote-no">${formatQuoteNumberSplit(q.quote_number)}</div>
            </div>
            <h1 class="kkvn-doc-title">${esc(q.doc_title || "御見積 BÁO GIÁ")}</h1>
            <div class="kkvn-date">${esc(formatDateDMY(q.quote_date))}</div>
          </div>

          <table class="kkvn-party-table">
            <tr>
              <td class="kkvn-party-left">
                <div class="kkvn-cust-name">${esc(q.customer_name)}</div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">住所 Địa chỉ</span>
                  <span class="kkvn-info-val">${esc(q.customer_address || "")}</span>
                </div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">電話番号Điện thoại</span>
                  <span class="kkvn-info-val">${esc(q.customer_phone || "")}</span>
                </div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">連絡先Liên hệ</span>
                  <span class="kkvn-info-val">${esc(q.customer_contact || "")}</span>
                </div>
              </td>
              <td class="kkvn-party-right">
                <div class="kkvn-comp-name">KYOWA KAKO VIET NAM CO., LTD</div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">住所 Địa chỉ</span>
                  <span class="kkvn-info-val">${esc(q.kkvn_address || "")}</span>
                </div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">承認者 Người duyệt</span>
                  <span class="kkvn-info-val bold-italic">${esc(q.approver_name)} ${esc(q.approver_phone)}</span>
                </div>
                <div class="kkvn-info-line">
                  <span class="kkvn-info-label">担当者 Người đảm trách</span>
                  <span class="kkvn-info-val bold-italic">${esc(q.pic_name)} ${esc(q.pic_phone)}</span>
                </div>
              </td>
            </tr>
          </table>

          <div class="kkvn-meta-lines">
            <div class="kkvn-meta-row">
              <span style="min-width:130px">プロジェクトDự Án :</span>
              <strong>${esc(q.project_name || "")}</strong>
            </div>
            <div class="kkvn-meta-row">
              <span style="min-width:130px">設置先Nơi lắp đặt :</span>
              <span>${esc(q.install_location || "")}</span>
            </div>
            <div class="kkvn-meta-row">
              <span style="min-width:130px">納期Thời gian đặt hàng :</span>
              <span><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</span>
            </div>
          </div>

          ${itemsTableHtml}

          <table class="kkvn-summary-block">
            ${
              anySecSubtotal
                ? `
              <tr>
                <td style="width:95px"></td>
                <td>${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}</td>
                <td style="width:106px;text-align:right;">${fmtPdfNum(q.subtotal_before_tax)}</td>
                <td style="width:92px"></td>
              </tr>
            `
                : ""
            }
            <tr>
              <td style="width:95px"></td>
              <td>TAX VAT &nbsp;&nbsp;&nbsp; ${Number(q.vat_percent || 0)}%</td>
              <td style="width:106px;text-align:right;">${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) : "-"}</td>
              <td style="width:92px"></td>
            </tr>
            <tr>
              <td style="width:95px"></td>
              <td>Total - After TAX</td>
              <td style="width:106px;text-align:right;font-size:10.5pt;">${fmtPdfNum(q.total_after_tax)}</td>
              <td style="width:92px"></td>
            </tr>
          </table>

          ${footerHtml}
        </div>
      `;
    }

    const isMobileViewport = window.innerWidth <= 840;
    const fitMobile = state.fitMobileA4 !== false;
    const mobileZoom =
      isMobileViewport && fitMobile
        ? Math.max(0.38, Math.min(1, (window.innerWidth - 28) / 794)).toFixed(3)
        : 1;
    const pickerOpen = Boolean(state.printPickerOpen);
    const stdTemplates = PRINT_TEMPLATES.filter((x) => x.group !== "calm");
    const calmTemplates = PRINT_TEMPLATES.filter((x) => x.group === "calm");

    container.innerHTML = `
      <div class="card no-print" style="padding:12px 14px;margin-bottom:12px;">
        <div class="row-between">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h2 class="card-title" style="margin:0">Xem Trước Bản In / Xuất PDF, Word & Excel</h2>
            ${getQuoteTypeBadgeHtml(q)}
            <span class="status-pill status-${Number(q.is_deleted || 0) === 1 ? "deleted" : esc(q.status)}">
              ${Number(q.is_deleted || 0) === 1 ? "Đã xóa" : QUOTE_STATUS_LABELS[q.status] || q.status}
            </span>
            ${hasDirectorEditedBadge(q) ? '<span class="director-edited-badge">Giám đốc chỉnh sửa và duyệt</span>' : ""}
          </div>
          <div class="row">
            <select onchange="App.loadQuotationById(this.value)">
              ${state.quotations
                .map(
                  (sq) => `
                <option value="${sq.id}" ${sq.id === q.id ? "selected" : ""}>
                  [${esc(sq.quote_number)}] ${esc(sq.customer_name)}
                </option>
              `,
                )
                .join("")}
            </select>
            <button type="button" class="btn ${pickerOpen ? "btn-navy" : ""}" onclick="App.togglePrintPicker()" title="Bấm để chọn 1 trong 22 mẫu biểu in (gồm 10 mẫu đằm · trang nhã mới) & chỉnh Logo chìm giữa trang">
              <span class="tpl-swatch-row" style="margin-right:2px;">
                ${activeTplObj.swatches.map((c) => `<span class="tpl-swatch" style="background:${c};height:13px;width:8px;"></span>`).join("")}
              </span>
              ${esc(activeTplObj.name)} ${pickerOpen ? "▴" : "▾"}
            </button>
            ${
              isMobileViewport
                ? `
              <button class="btn" onclick="App.toggleMobileA4Fit()">
                ${fitMobile ? `${iconSvg("zoom")} Phóng to 100%` : `${iconSvg("zoom")} Thu vừa màn hình ĐT`}
              </button>
            `
                : ""
            }
            <button class="btn" onclick="App.showTab('flow2')">
              ${canUserEditQuote(q) ? `${iconSvg("edit")} Chỉnh sửa` : `${iconSvg("eye")} Xem chi tiết`}
            </button>
            ${
              canUserSendBasicQuote(q)
                ? `
              <button class="btn" style="background:#0891b2;color:#fff;border-color:#0e7490;" onclick="App.sendBasicQuote(this)" title="Xuất file PDF Báo giá căn bản (mộc nhỏ, chữ ký người lập, không watermark), đánh dấu Đã gửi và thông báo Giám đốc">
                ${iconSvg("send")} Gửi báo giá
              </button>
            `
                : ""
            }
            ${
              canUserMarkSent(q)
                ? `
              <button class="btn" style="background:#2563eb;color:#fff;border-color:#1d4ed8;" onclick="App.openMarkSentModal(${q.id})" title="Ghi nhận ngày gửi và cách gửi (Email / Zalo / Giấy) cho báo giá chính thức đã duyệt">
                ${iconSvg("mail")} Đánh dấu Đã gửi KH
              </button>
            `
                : ""
            }
            <button class="btn ${!expState.allowed ? "btn-export-locked" : ""}" id="btnExportPdfDirect"
                    ${!expState.allowed ? "disabled" : ""}
                    onclick="App.exportActiveQuoteToPdf(this)"
                    title="${expState.allowed ? "Tải trực tiếp file PDF (.pdf) chuẩn khổ A4 về máy" : esc(expState.reason)}">
              ${iconSvg("download")} Xuất PDF (.pdf)
            </button>
            <button class="btn ${!expState.allowed ? "btn-export-locked" : ""}" id="btnExportWordDirect"
                    ${!expState.allowed ? "disabled" : ""}
                    onclick="App.exportActiveQuoteToWord()"
                    title="${expState.allowed ? "Tải về file Word (.doc) theo mẫu đang chọn để chỉnh sửa trong Microsoft Word" : esc(expState.reason)}">
              ${iconSvg("doc")} Xuất Word (.doc)
            </button>
            <button class="btn ${!expState.allowed ? "btn-export-locked" : ""}" id="btnExportExcelDirect"
                    ${!expState.allowed ? "disabled" : ""}
                    onclick="App.exportActiveQuoteToExcel()"
                    title="${expState.allowed ? "Tải về file Excel (.xlsx) chuẩn bảng tính báo giá KKVN" : esc(expState.reason)}">
              ${iconSvg("table")} Xuất Excel (.xlsx)
            </button>
            <button class="btn btn-navy ${!expState.allowed ? "btn-export-locked" : ""}" id="btnPrintDirect"
                    ${!expState.allowed ? "disabled" : ""}
                    onclick="App.printActiveQuote()"
                    title="${expState.allowed ? "Mở hộp thoại kết nối máy in để in giấy trực tiếp" : esc(expState.reason)}">
              ${iconSvg("printer")} In
            </button>
          </div>
        </div>
        ${
          !expState.allowed
            ? `
          <div style="margin-top:8px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="export-disabled-note" id="exportDisabledNote">
              ${iconSvg("lock")} ${esc(expState.reason)}
            </span>
            ${
              expState.code === "DELIVERY_PLACE_REQUIRED" && canUserEditQuote(q)
                ? (() => {
                    const dpPrint = resolveDeliveryPlace(q.terms);
                    return `
                <div class="row" style="gap:6px;align-items:center;">
                  <select id="printQuickDeliverySelect" style="height:30px;font-size:12px;border-color:#f59e0b;" onchange="App.onQuickSelectDeliveryPlaceInPrint(this.value)">
                    <option value="" ${!dpPrint.type ? "selected" : ""}>-- Chọn địa điểm giao hàng --</option>
                    <option value="kyowa_factory" ${dpPrint.type === "kyowa_factory" ? "selected" : ""}>Nhà máy Kyowa</option>
                    <option value="construction_site" ${dpPrint.type === "construction_site" ? "selected" : ""}>Tại chân công trình</option>
                    <option value="other" ${dpPrint.type === "other" ? "selected" : ""}>Khác (Nhập tay)...</option>
                  </select>
                  ${
                    dpPrint.type === "other"
                      ? `
                    <input type="text" id="printQuickDeliveryCustom" value="${esc(dpPrint.vi)}" placeholder="Nhập địa điểm giao hàng..." style="height:30px;font-size:12px;width:220px;">
                    <button type="button" class="btn btn-sm btn-primary" onclick="App.onQuickSaveCustomDeliveryPlaceInPrint()">Áp dụng</button>
                  `
                      : ""
                  }
                </div>
              `;
                  })()
                : ""
            }
          </div>
        `
            : expState.isBasic
              ? `
          <div style="margin-top:8px;font-size:12px;color:#0e7490;font-weight:600;">
            ${iconSvg("checkCircle")} Báo giá căn bản: Xuất PDF/Excel trực tiếp không cần duyệt · Đóng mộc nhỏ + Chữ ký người lập (${esc(stampInfo.signerName)}) · Không có watermark.
          </div>
        `
              : `
          <div style="margin-top:8px;font-size:12px;color:#166534;font-weight:600;">
            ${iconSvg("checkCircle")} Báo giá chính thức đã duyệt: Đóng mộc chuẩn + Chữ ký Giám đốc (${esc(stampInfo.signerName)}).
          </div>
        `
        }

        <div class="print-quick-opts-bar">
          ${(() => {
            const lockedPrintOpts = !canUserEditQuote(q);
            const lockOptTitle = esc(getActiveQuoteLockMessage(q));
            const disAttr = lockedPrintOpts
              ? `disabled style="padding:2px 8px;font-size:11.5px;opacity:0.55;cursor:not-allowed;" title="${lockOptTitle}"`
              : 'style="padding:2px 8px;font-size:11.5px;"';
            return `
              <div class="cfg-pill-group">
                <span class="cfg-pill-label">Hiển thị giá:</span>
                <button type="button" class="btn btn-sm ${rendered.mode === "itemized" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuotePriceDisplayMode('itemized')">Chi tiết</button>
                <button type="button" class="btn btn-sm ${rendered.mode === "per_section" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuotePriceDisplayMode('per_section')">1 giá từng hệ</button>
                <!-- <button type="button" class="btn btn-sm ${rendered.mode === "single_total" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuotePriceDisplayMode('single_total')">1 giá tổng</button> -->
                <button type="button" class="btn btn-sm ${rendered.mode === "custom_groups" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuotePriceDisplayMode('custom_groups')">Gộp nhóm</button>
              </div>
              <div class="cfg-pill-group">
                <span class="cfg-pill-label">Thông số:</span>
                <button type="button" class="btn btn-sm ${rendered.specLevel === "basic" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuoteSpecDetailLevel('basic')">Cơ bản (Gọn)</button>
                <button type="button" class="btn btn-sm ${rendered.specLevel === "detailed" ? "btn-navy" : ""}" ${disAttr} onclick="App.setQuoteSpecDetailLevel('detailed')">Chi tiết (Đầy đủ)</button>
              </div>
              ${
                lockedPrintOpts &&
                (q.status === "approved" ||
                  q.status === "sent" ||
                  q.status === "pending_approval")
                  ? `<span style="font-size:11.5px;color:#b45309;font-weight:700;">${iconSvg("lock")}${q.status === "pending_approval" ? "Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn" : "Đã duyệt (Khóa nội dung in)"}</span>`
                  : ""
              }
              `;
          })()}
        </div>

        ${
          pickerOpen
            ? `
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
            
            

            <div class="tpl-picker-section-lbl">Mẫu Tiêu Chuẩn & Hiện Đại (${stdTemplates.length} mẫu)</div>
            <div class="template-picker-grid">
              ${stdTemplates
                .map(
                  (item) => `
                <button type="button" class="tpl-card ${tpl === item.id ? "active" : ""}" onclick="App.setPrintTemplate('${item.id}')" title="${esc(item.desc)}">
                  <span class="tpl-swatch-row">
                    ${item.swatches.map((c) => `<span class="tpl-swatch" style="background:${c};"></span>`).join("")}
                  </span>
                  <span class="tpl-card-title">${esc(item.name)}</span>
                </button>
              `,
                )
                .join("")}
            </div>
            <div class="template-picker-grid">
              ${calmTemplates
                .map(
                  (item) => `
                <button type="button" class="tpl-card ${tpl === item.id ? "active" : ""}" onclick="App.setPrintTemplate('${item.id}')" title="${esc(item.desc)}">
                  <span class="tpl-swatch-row">
                    ${item.swatches.map((c) => `<span class="tpl-swatch" style="background:${c};"></span>`).join("")}
                  </span>
                  <span class="tpl-card-title">${esc(item.name)}</span>
                </button>
              `,
                )
                .join("")}
            </div>

            <div class="watermark-controls-bar">
              ${
                expState.isBasic
                  ? `
                <span style="font-size:12px;font-weight:700;color:#0e7490;">
                  ${iconSvg("layers")} Báo giá căn bản: Tự động tắt watermark theo quy định (chỉ đóng mộc nhỏ + chữ ký người lập).
                </span>
              `
                  : `
                <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:var(--navy);cursor:pointer;">
                  <input type="checkbox" ${showWatermark ? "checked" : ""} onchange="App.togglePrintWatermark(this.checked)" style="width:15px;height:15px;">
                  ${iconSvg("layers")} Logo chìm giữa mỗi trang (Watermark)
                </label>
              `
              }

              <div class="row" style="align-items:center;gap:10px;">
                ${
                  showWatermark
                    ? `
                  <div class="row" style="align-items:center;gap:4px;">
                    <span style="font-size:11.5px;font-weight:700;color:var(--muted);">Độ mờ:</span>
                    ${[
                      { v: 0.06, lbl: "6%" },
                      { v: 0.1, lbl: "10%" },
                      { v: 0.15, lbl: "15%" },
                      { v: 0.22, lbl: "22%" },
                    ]
                      .map(
                        (o) => `
                      <button type="button" class="btn btn-sm ${Math.abs(wmOpacity - o.v) < 0.005 ? "btn-navy" : ""}"
                              style="padding:2px 7px;font-size:11.5px;"
                              onclick="App.setPrintWatermarkOpacity(${o.v})">${o.lbl}</button>
                    `,
                      )
                      .join("")}
                  </div>

                  <div class="row" style="align-items:center;gap:4px;">
                    <span style="font-size:11.5px;font-weight:700;color:var(--muted);">Cỡ Logo:</span>
                    ${[
                      { v: 380, lbl: "Vừa" },
                      { v: 490, lbl: "To" },
                      { v: 590, lbl: "Rất to" },
                    ]
                      .map(
                        (sz) => `
                      <button type="button" class="btn btn-sm ${wmSize === sz.v ? "btn-navy" : ""}"
                              style="padding:2px 7px;font-size:11.5px;"
                              onclick="App.setPrintWatermarkSize(${sz.v})">${sz.lbl}</button>
                    `,
                      )
                      .join("")}
                  </div>
                `
                    : ""
                }
                <button type="button" class="btn btn-sm" onclick="App.togglePrintPicker()" style="padding:2px 9px;font-size:11.5px;">
                  ▲ Thu gọn
                </button>
              </div>
            </div>
          </div>
        `
            : ""
        }
      </div>

      <div class="a4-preview-wrapper ${isMobileViewport && fitMobile ? "mobile-fit-mode" : ""}">
        <div class="kkvn-sheet ${activeTplObj.group === "calm" ? "tpl-calm-base " : ""}tpl-${esc(tpl)}" style="${mobileZoom < 1 ? `zoom: ${mobileZoom};` : ""}">
          ${watermarkLayerHtml}
          ${sheetBodyHtml}
        </div>
      </div>
    `;

    // Tách nền trắng & tạo sẵn PNG Watermark trong suốt cho hiển thị, In từng trang và xuất PDF/Word cực sắc nét
    if (showWatermark) {
      getTransparentWatermarkDataUrl(wmOpacity).then((pngUrl) => {
        const wmEl = document.getElementById("sheetWatermarkImg");
        if (wmEl && pngUrl) {
          wmEl.src = pngUrl;
          wmEl.style.opacity = "1";
          wmEl.style.mixBlendMode = "normal";
        }
        // Trên màn hình xem trước, nếu báo giá dài nhiều trang A4 thì lặp Watermark đều ở giữa mỗi trang
        const syncScreenWatermarkPages = () => {
          const sheetNode = container?.querySelector?.(".kkvn-sheet");
          const layerEl = sheetNode?.querySelector?.(".kkvn-watermark-layer");
          const curWmEl = document.getElementById("sheetWatermarkImg");
          if (!sheetNode || !layerEl || !curWmEl) return;
          layerEl
            .querySelectorAll(".kkvn-watermark-extra")
            .forEach((n) => n.remove());
          const a4PagePx = Math.round(
            (sheetNode.offsetWidth || 794) * (297 / 210),
          );
          const totalH = sheetNode.scrollHeight || 0;
          // Khớp đúng ngưỡng 1.25 trang A4 của bộ cắt PDF để không vẽ thêm watermark lơ lửng cho báo giá 1 trang
          const estPages =
            totalH <= a4PagePx * 1.25
              ? 1
              : Math.max(2, Math.ceil(totalH / Math.max(1, a4PagePx)));
          if (estPages > 1) {
            layerEl.classList.add("multi-page-screen");
            let firstSlot = layerEl.querySelector(".kkvn-watermark-page-slot");
            if (!firstSlot) {
              firstSlot = document.createElement("div");
              firstSlot.className = "kkvn-watermark-page-slot";
              curWmEl.parentNode.insertBefore(firstSlot, curWmEl);
              firstSlot.appendChild(curWmEl);
            }
            firstSlot.style.top = "0px";
            firstSlot.style.height = `${a4PagePx}px`;
            for (let p = 1; p < estPages; p++) {
              const slot = document.createElement("div");
              slot.className =
                "kkvn-watermark-page-slot kkvn-watermark-extra no-print";
              slot.style.top = `${p * a4PagePx}px`;
              slot.style.height = `${Math.min(a4PagePx, Math.max(220, totalH - p * a4PagePx))}px`;
              const cloneImg = curWmEl.cloneNode(false);
              cloneImg.removeAttribute("id");
              slot.appendChild(cloneImg);
              layerEl.appendChild(slot);
            }
          } else {
            layerEl.classList.remove("multi-page-screen");
          }
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(syncScreenWatermarkPages);
        } else {
          syncScreenWatermarkPages();
        }
      });
    }
  }

  async function onQuickSelectDeliveryPlaceInPrint(val) {
    const q = state.activeQuote;
    if (!q) return;
    q.terms = q.terms || {};
    const type = String(val || "").trim();
    q.terms.delivery_place_type = type;
    if (type === "kyowa_factory") {
      q.terms.delivery_place_vi = DELIVERY_PLACE_PRESETS.kyowa_factory.vi;
      q.terms.delivery_place_jp = DELIVERY_PLACE_PRESETS.kyowa_factory.jp;
    } else if (type === "construction_site") {
      q.terms.delivery_place_vi = DELIVERY_PLACE_PRESETS.construction_site.vi;
      q.terms.delivery_place_jp = DELIVERY_PLACE_PRESETS.construction_site.jp;
    } else if (type === "other") {
      const curVi = String(q.terms.delivery_place_vi || "").trim();
      if (
        curVi === DELIVERY_PLACE_PRESETS.kyowa_factory.vi ||
        curVi === DELIVERY_PLACE_PRESETS.construction_site.vi
      ) {
        q.terms.delivery_place_vi = "";
      }
      q.terms.delivery_place_jp = q.terms.delivery_place_vi || "";
      renderPrintView();
      setTimeout(
        () => document.getElementById("printQuickDeliveryCustom")?.focus(),
        20,
      );
      return;
    } else {
      q.terms.delivery_place_vi = "";
      q.terms.delivery_place_jp = "";
      renderPrintView();
      return;
    }
    if (q.id && canUserEditQuote(q) && !isDirectorEmergencyEdit(q)) {
      await saveActiveQuotation();
    }
    renderPrintView();
    toast(`Đã chọn Địa điểm giao hàng: ${q.terms.delivery_place_vi}`);
  }

  async function onQuickSaveCustomDeliveryPlaceInPrint() {
    const q = state.activeQuote;
    if (!q) return;
    const inp = document.getElementById("printQuickDeliveryCustom");
    const txt = String(inp?.value || "").trim();
    if (!txt) {
      toast(
        "Vui lòng nhập nội dung Địa điểm giao hàng (Khác) trước khi áp dụng.",
      );
      if (inp) {
        inp.style.borderColor = "var(--red)";
        inp.focus();
      }
      return;
    }
    q.terms = q.terms || {};
    q.terms.delivery_place_type = "other";
    q.terms.delivery_place_vi = txt;
    q.terms.delivery_place_jp = txt;
    if (q.id && canUserEditQuote(q) && !isDirectorEmergencyEdit(q)) {
      await saveActiveQuotation();
    }
    renderPrintView();
    toast(`Đã áp dụng Địa điểm giao hàng: ${txt}`);
  }

  // ===========================================================================
  // XUẤT FILE WORD (.doc) & EXCEL (.xlsx) CHUẨN BIỂU MẪU BÁO GIÁ KKVN
  // ===========================================================================
  async function fetchImageAsDataUrl(url) {
    if (!url) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  function makeSafeFileName(q, ext) {
    const qNo = String(q.quote_number || "BaoGia").replace(
      /[^a-zA-Z0-9_-]/g,
      "_",
    );
    const cust = String(q.customer_name || "KhachHang")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32);
    return `Bao_Gia_${qNo}_${cust || "KKVN"}.${ext}`;
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
  }

  function ensureHtml2PdfLoaded() {
    if (typeof window.html2pdf === "function")
      return Promise.resolve(window.html2pdf);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src =
        "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
      s.onload = () => resolve(window.html2pdf);
      s.onerror = () => reject(new Error("Không thể tải thư viện tạo PDF."));
      document.head.appendChild(s);
    });
  }

  async function printActiveQuote() {
    const q = state.activeQuote;
    if (!q) {
      toast("Chưa có báo giá nào đang mở để in.");
      return;
    }
    const ok = await verifyServerExportPermission(q, "print");
    if (!ok) return;
    window.print();
  }

  // Tính toán các điểm ngắt trang A4 thông minh theo đúng ranh giới dòng bảng (<tr>),
  // tiêu đề hệ/khu vực (chống mồ côi) và toàn bộ khối Ghi chú + Mộc đỏ (.kkvn-footer-grid)
  function computeSmartPdfPageSlices({
    domW,
    domH,
    blocks,
    tableRect,
    theadRect,
  }) {
    const a4Ratio = 297 / 210;
    const pageDomH = domW * a4Ratio;
    // Giữ nguyên chế độ co gọn 1 trang A4 cho báo giá ngắn (<= 1.25 trang)
    if (domH <= pageDomH * 1.25) {
      return {
        isSinglePage: true,
        slices: [
          {
            startY: 0,
            endY: domH,
            topMarginDom: 0,
            repeatThead: false,
            closeTableTop: false,
            closeTableBottom: false,
          },
        ],
      };
    }

    const pxPerMm = domW / 210;
    const topMarginNext = 10 * pxPerMm; // Lề trên 10mm cho trang 2 trở đi
    const bottomMarginAll = 12 * pxPerMm; // Lề dưới 12mm (khoảng thở + số trang)
    const theadH = theadRect ? theadRect.height : 0;
    const usablePage1 = pageDomH - bottomMarginAll;

    const sorted = (blocks || [])
      .filter((b) => b && b.bottom > b.top)
      .slice()
      .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

    const slices = [];
    let curY = 0;
    let pageIdx = 0;

    while (curY < domH - 2 && pageIdx < 60) {
      const hasTableRowsLeft = sorted.some(
        (b) => b.inItemsTable && b.bottom > curY + 4,
      );
      const startsInTableBody = Boolean(
        pageIdx > 0 &&
        tableRect &&
        theadRect &&
        curY >= theadRect.bottom - 1.5 &&
        curY < tableRect.bottom - 4 &&
        (hasTableRowsLeft || !sorted.some((b) => b.inItemsTable)),
      );
      const repeatThead = startsInTableBody;
      const topMarginDom = pageIdx === 0 ? 0 : topMarginNext;
      const availH =
        pageIdx === 0
          ? usablePage1
          : pageDomH -
            topMarginNext -
            bottomMarginAll -
            (repeatThead ? theadH : 0);

      const rawEnd = curY + Math.max(80, availH);
      if (rawEnd >= domH - 2) {
        slices.push({
          startY: curY,
          endY: domH,
          topMarginDom,
          repeatThead,
          closeTableTop: startsInTableBody && !repeatThead,
          closeTableBottom: false,
        });
        break;
      }

      // Lùi điểm cắt về đúng đầu khối (tr / summary / footer+mộc đỏ) để không cắt ngang chữ hoặc con dấu
      let cutY = rawEnd;
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        for (const blk of sorted) {
          if (blk.top < cutY - 0.5 && blk.bottom > cutY + 0.5) {
            if (blk.top > curY + 24) {
              cutY = blk.top;
              moved = true;
              break;
            }
          }
        }
        // Chống tiêu đề khu vực / tiêu đề hệ (A./, E2...) nằm mồ côi ở cuối trang
        let lastEnded = null;
        for (const blk of sorted) {
          if (blk.bottom <= cutY + 1.5 && blk.top >= curY - 0.5) {
            if (!lastEnded || blk.bottom > lastEnded.bottom) {
              lastEnded = blk;
            }
          }
        }
        if (lastEnded && lastEnded.isHeader && lastEnded.top > curY + 24) {
          cutY = lastEnded.top;
          moved = true;
        }
        if (!moved) break;
      }

      if (cutY <= curY + 24) {
        cutY = rawEnd;
      }

      const endsInTableBody = Boolean(
        tableRect && cutY > tableRect.top + 4 && cutY < tableRect.bottom - 2,
      );

      slices.push({
        startY: curY,
        endY: cutY,
        topMarginDom,
        repeatThead,
        closeTableTop: startsInTableBody && !repeatThead,
        closeTableBottom: endsInTableBody,
      });

      curY = cutY;
      pageIdx++;
    }

    return { isSinglePage: false, slices };
  }

  function loadImgFromDataUrl(dataUrl) {
    if (!dataUrl) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function exportActiveQuoteToPdf(btnEl = null, opts = {}) {
    const q = state.activeQuote;
    if (!q) {
      toast("Chưa có báo giá nào đang mở để xuất PDF.");
      return;
    }
    if (!opts.skipServerCheck) {
      const ok = await verifyServerExportPermission(q, "pdf");
      if (!ok) return;
    }

    const sheetEl = document.querySelector("#view-print .kkvn-sheet");
    if (!sheetEl) {
      renderPrintView();
    }
    const targetSheet = document.querySelector("#view-print .kkvn-sheet");
    if (!targetSheet) {
      toast("Không tìm thấy khung biểu mẫu báo giá A4.");
      return;
    }

    const origText = btnEl ? btnEl.innerHTML : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = `${iconSvg("clock")} Đang xuất PDF...`;
    }

    const savedScrollX = window.scrollX || window.pageXOffset || 0;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;

    try {
      await ensureHtml2PdfLoaded();

      const expState = getQuoteExportState(q);
      // Mã 22(1): Báo giá căn bản tuyệt đối không vẽ watermark
      const effectiveShowWatermark = expState.isBasic
        ? false
        : state.printWatermark !== false;
      const wmOpacity = Number(state.printWatermarkOpacity || 0.1);
      const wmSizePx = Number(state.printWatermarkSize || 490);
      const wmDataUrl = effectiveShowWatermark
        ? await getTransparentWatermarkDataUrl(wmOpacity)
        : null;

      // Tạo bản sao .kkvn-sheet với width: 100% để khớp chính xác khung 210mm A4
      const clone = targetSheet.cloneNode(true);
      clone.style.zoom = "1";
      clone.style.width = "100%";
      clone.style.maxWidth = "100%";
      clone.style.minHeight = "auto";
      clone.style.margin = "0";
      clone.style.boxShadow = "none";
      clone.style.boxSizing = "border-box";
      clone.style.background = "#ffffff";

      // Gỡ lớp watermark tĩnh khỏi clone để tự vẽ căn giữa sắc nét trên TỪNG trang PDF (không bị cắt đôi)
      const wmLayerInClone = clone.querySelector(".kkvn-watermark-layer");
      if (wmLayerInClone) wmLayerInClone.remove();

      // Nhúng toàn bộ ảnh Logo & Con dấu sang Base64 trên bản sao để html2canvas vẽ đầy đủ 100%
      const imgs = Array.from(clone.querySelectorAll("img"));
      await Promise.all(
        imgs.map(async (img) => {
          const src = img.getAttribute("src");
          if (src && !src.startsWith("data:")) {
            const dataUrl = await fetchImageAsDataUrl(src);
            if (dataUrl) img.setAttribute("src", dataUrl);
          }
        }),
      );

      // Đưa scroll về (0, 0) để tránh html2canvas lệch tọa độ khi trang đang cuộn
      window.scrollTo(0, 0);

      const filename = makeSafeFileName(q, "pdf");
      const opt = {
        margin: 0,
        filename,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: {
          scale: 2.5,
          useCORS: true,
          allowTaint: true,
          backgroundColor: "#ffffff",
          logging: false,
        },
        jsPDF: {
          unit: "mm",
          format: "a4",
          orientation: "portrait",
        },
      };

      const worker = window.html2pdf().set(opt).from(clone);
      // Bước 1: Dựng container đúng chiều rộng A4 để đo chính xác tọa độ từng dòng bảng & khối Mộc đỏ
      await worker.toContainer();

      const sheetInContainer =
        worker.prop.container?.querySelector(".kkvn-sheet") ||
        worker.prop.container?.firstElementChild;
      let domW = 0;
      let domH = 0;
      let tableRect = null;
      let theadRect = null;
      const atomicBlocks = [];

      if (sheetInContainer) {
        const rootRect = sheetInContainer.getBoundingClientRect();
        domW = rootRect.width;
        domH = rootRect.height;

        const relRect = (el) => {
          const r = el.getBoundingClientRect();
          return {
            top: Math.max(0, r.top - rootRect.top),
            bottom: Math.max(0, r.bottom - rootRect.top),
            left: Math.max(0, r.left - rootRect.left),
            right: Math.max(0, r.right - rootRect.left),
            width: r.width,
            height: r.height,
          };
        };

        const itemsTable = sheetInContainer.querySelector(".kkvn-items-table");
        if (itemsTable) {
          tableRect = relRect(itemsTable);
          const theadEl = itemsTable.querySelector("thead");
          if (theadEl) theadRect = relRect(theadEl);
          itemsTable.querySelectorAll("tbody > tr").forEach((tr) => {
            const rr = relRect(tr);
            if (rr.height > 0) {
              atomicBlocks.push({
                top: rr.top,
                bottom: rr.bottom,
                inItemsTable: true,
                isHeader:
                  tr.classList.contains("sec-header-row") ||
                  tr.classList.contains("system-header-row"),
              });
            }
          });
        }

        // Khối tổng tiền (Before TAX / VAT / After TAX) giữ nguyên không tách rời
        sheetInContainer
          .querySelectorAll(
            '.kkvn-summary-block, [class$="-summary-wrap"], [class$="-summary-table"]',
          )
          .forEach((el) => {
            const rr = relRect(el);
            if (rr.height > 0)
              atomicBlocks.push({
                top: rr.top,
                bottom: rr.bottom,
                isHeader: false,
              });
          });

        // Toàn bộ khối Ghi chú ①-⑦ + Duyệt giá báo + Phòng Kinh Doanh + Mộc đỏ & Chữ ký giữ nguyên 1 khối liền
        // (nếu ghi chú quá dài > 65% chiều cao A4 thì bảo vệ riêng từng dải .calm-footer-band để không bao giờ cắt đôi Mộc đỏ)
        const footerGrid = sheetInContainer.querySelector(".kkvn-footer-grid");
        if (footerGrid) {
          const rr = relRect(footerGrid);
          const maxSingleBlockH = domW * (297 / 210) * 0.68;
          if (rr.height > 0 && rr.height <= maxSingleBlockH) {
            atomicBlocks.push({
              top: rr.top,
              bottom: rr.bottom,
              isHeader: false,
            });
          } else if (rr.height > 0) {
            const bands = footerGrid.querySelectorAll(".calm-footer-band");
            if (bands.length > 0) {
              bands.forEach((b) => {
                const br = relRect(b);
                if (br.height > 0)
                  atomicBlocks.push({
                    top: br.top,
                    bottom: br.bottom,
                    isHeader: false,
                  });
              });
            } else {
              atomicBlocks.push({
                top: rr.top,
                bottom: rr.bottom,
                isHeader: false,
              });
            }
          }
        }
      }

      // Bước 2: Chụp toàn bộ biểu mẫu sang Canvas 1 lần duy nhất (html2pdf tự dọn overlay sau khi chụp)
      await worker.toCanvas();
      const rawCanvas = worker.prop.canvas;
      const wmImgObj = wmDataUrl ? await loadImgFromDataUrl(wmDataUrl) : null;

      const drawWatermarkOnCanvas = (ctx, cW, cH, sX) => {
        if (!effectiveShowWatermark || !wmImgObj || !wmImgObj.naturalWidth)
          return;
        const drawW = Math.min(
          Math.round(wmSizePx * sX),
          Math.round(cW * 0.82),
        );
        const drawH = Math.round(
          drawW * (wmImgObj.naturalHeight / wmImgObj.naturalWidth),
        );
        const wx = Math.round((cW - drawW) / 2);
        const wy = Math.round((cH - drawH) / 2);
        ctx.save();
        ctx.globalCompositeOperation = "multiply";
        ctx.drawImage(wmImgObj, wx, wy, drawW, drawH);
        ctx.restore();
      };

      if (
        rawCanvas &&
        rawCanvas.width > 0 &&
        rawCanvas.height > 0 &&
        domW > 0 &&
        domH > 0
      ) {
        const a4Ratio = 297 / 210;
        const plan = computeSmartPdfPageSlices({
          domW,
          domH,
          blocks: atomicBlocks,
          tableRect,
          theadRect,
        });

        if (plan.isSinglePage) {
          // Báo giá 1 trang: giữ nguyên chuẩn hóa co gọn vừa khít 1 trang A4
          const maxSinglePageH = Math.floor(rawCanvas.width * a4Ratio);
          let finalCanvas = rawCanvas;
          let scaleX = rawCanvas.width / domW;
          if (rawCanvas.height > maxSinglePageH) {
            const normCanvas = document.createElement("canvas");
            normCanvas.height = rawCanvas.height + 16;
            normCanvas.width = Math.ceil(normCanvas.height / a4Ratio);
            const ctx = normCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, normCanvas.width, normCanvas.height);
            const offsetX = Math.round(
              (normCanvas.width - rawCanvas.width) / 2,
            );
            ctx.drawImage(rawCanvas, offsetX, 8);
            finalCanvas = normCanvas;
            scaleX = rawCanvas.width / domW;
          } else {
            const fullA4 = document.createElement("canvas");
            fullA4.width = rawCanvas.width;
            fullA4.height = maxSinglePageH;
            const ctx = fullA4.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, fullA4.width, fullA4.height);
            ctx.drawImage(rawCanvas, 0, 0);
            finalCanvas = fullA4;
          }
          drawWatermarkOnCanvas(
            finalCanvas.getContext("2d"),
            finalCanvas.width,
            finalCanvas.height,
            scaleX,
          );
          worker.prop.canvas = finalCanvas;
          await worker.save();
        } else {
          // Báo giá nhiều trang: cắt theo đúng ranh giới dòng bảng & khối Mộc đỏ, lặp lại tiêu đề bảng <thead>, không cắt ngang chữ!
          const scaleX = rawCanvas.width / domW;
          const scaleY = rawCanvas.height / domH;
          const pageW = rawCanvas.width;
          const pageH = Math.floor(pageW * a4Ratio);
          const totalPages = plan.slices.length;

          const pageCanvas = document.createElement("canvas");
          pageCanvas.width = pageW;
          pageCanvas.height = pageH;
          const pCtx = pageCanvas.getContext("2d");

          const renderSliceToPage = (slice, pageIndex) => {
            pCtx.fillStyle = "#ffffff";
            pCtx.fillRect(0, 0, pageW, pageH);

            let destY = Math.round(slice.topMarginDom * scaleY);
            const borderPx = Math.max(1, Math.round(scaleY));

            // Lặp lại tiêu đề bảng (STT | Chi Tiết | Đơn Vị | SL | Đơn giá | Thành Tiền | Ghi Chú) ở đầu trang 2+
            if (slice.repeatThead && theadRect) {
              const thSrcY = Math.max(
                0,
                Math.floor(theadRect.top * scaleY) - 1,
              );
              const thSrcH = Math.min(
                rawCanvas.height - thSrcY,
                Math.ceil(theadRect.height * scaleY) + 1,
              );
              if (thSrcH > 0) {
                pCtx.drawImage(
                  rawCanvas,
                  0,
                  thSrcY,
                  pageW,
                  thSrcH,
                  0,
                  destY,
                  pageW,
                  thSrcH,
                );
                destY += thSrcH;
              }
            }

            const srcY = Math.max(0, Math.round(slice.startY * scaleY));
            const srcH = Math.max(
              1,
              Math.min(
                rawCanvas.height - srcY,
                Math.round((slice.endY - slice.startY) * scaleY),
              ),
            );
            const maxDrawH = Math.min(srcH, pageH - destY);
            if (maxDrawH > 0) {
              pCtx.drawImage(
                rawCanvas,
                0,
                srcY,
                pageW,
                maxDrawH,
                0,
                destY,
                pageW,
                maxDrawH,
              );
            }

            // Đóng nét viền bảng sắc nét ở mép cắt trên/dưới khi bảng trải dài nhiều trang
            if (tableRect) {
              const tblX = Math.round(tableRect.left * scaleX);
              const tblW = Math.round(tableRect.width * scaleX);
              pCtx.fillStyle = "#000000";
              if (slice.closeTableTop) {
                pCtx.fillRect(tblX, destY, tblW, borderPx);
              }
              if (slice.closeTableBottom) {
                pCtx.fillRect(
                  tblX,
                  Math.min(pageH - borderPx, destY + maxDrawH - borderPx),
                  tblW,
                  borderPx,
                );
              }
            }

            // Vẽ Watermark Logo chìm căn giữa mỗi trang (chỉ cho báo giá chính thức khi bật watermark)
            drawWatermarkOnCanvas(pCtx, pageW, pageH, scaleX);

            // Số trang tinh tế ở góc phải dưới cùng
            pCtx.save();
            pCtx.fillStyle = "#64748b";
            pCtx.font = `${Math.round(9 * scaleY)}px "Times New Roman", serif`;
            pCtx.textAlign = "right";
            pCtx.textBaseline = "bottom";
            const rightEdgeX = tableRect
              ? Math.round(tableRect.right * scaleX)
              : Math.round(pageW - 10 * (pageW / 210));
            const footY = Math.round(pageH - 4.5 * (pageW / 210));
            pCtx.fillText(
              `Trang ${pageIndex + 1} / ${totalPages}`,
              rightEdgeX,
              footY,
            );
            pCtx.restore();
          };

          // Khởi tạo jsPDF thông qua trang 1 rồi ghép các trang tiếp theo bằng đúng 1 canvas tái sử dụng
          renderSliceToPage(plan.slices[0], 0);
          worker.prop.canvas = pageCanvas;
          await worker.toPdf();

          for (let p = 1; p < totalPages; p++) {
            renderSliceToPage(plan.slices[p], p);
            worker.prop.pdf.addPage();
            const imgData = pageCanvas.toDataURL("image/jpeg", 0.98);
            worker.prop.pdf.addImage(imgData, "jpeg", 0, 0, 210, 297);
          }
          worker.prop.pdf.save(filename);
        }
      } else {
        await worker.save();
      }
      toast(`Đã tải xuống file PDF: ${filename}`);
    } catch (err) {
      toast("Lỗi khi xuất file PDF: " + (err.message || err));
    } finally {
      window.scrollTo(savedScrollX, savedScrollY);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origText || `${iconSvg("download")} Xuất PDF (.pdf)`;
      }
    }
  }

  async function exportActiveQuoteToWord() {
    const q = state.activeQuote;
    if (!q) {
      toast("Chưa có báo giá nào đang mở để xuất Word.");
      return;
    }
    const ok = await verifyServerExportPermission(q, "word");
    if (!ok) return;
    recalcActiveQuoteTotals();
    const t = q.terms || {};
    const expState = getQuoteExportState(q);
    const stampInfo = getQuoteStampAndSigner(q);
    const stampImgPath = stampInfo.stampSrc;

    const tpl = state.printTemplate || "executive";
    // Mã 22(1): Báo giá căn bản không có watermark
    const showWatermark = expState.isBasic
      ? false
      : state.printWatermark !== false;
    const wmOpacity = Number(state.printWatermarkOpacity || 0.1);
    const wmSizePt = Math.round(Number(state.printWatermarkSize || 490) * 0.72);
    const wmHeightPt = Math.round(wmSizePt * 0.46);

    const themeColorsMap = {
      executive: {
        primary: "#1f3864",
        headBg: "#1f3864",
        headFg: "#ffffff",
        secBg: "#e2e8f0",
        grandBg: "#1f3864",
        grandFg: "#ffffff",
        accent: "#4e954d",
      },
      "kyowa-green": {
        primary: "#2e7d32",
        headBg: "#2e7d32",
        headFg: "#ffffff",
        secBg: "#e8f5e9",
        grandBg: "#2e7d32",
        grandFg: "#ffffff",
        accent: "#4e954d",
      },
      "japanese-jis": {
        primary: "#111827",
        headBg: "#f1f5f9",
        headFg: "#111827",
        secBg: "#f3f4f6",
        grandBg: "#f8fafc",
        grandFg: "#111827",
        accent: "#111827",
      },
      classic: {
        primary: "#1f3864",
        headBg: "#e2e8f0",
        headFg: "#000000",
        secBg: "#f1f5f9",
        grandBg: "#f0fdf4",
        grandFg: "#000000",
        accent: "#1f3864",
      },
      "luxury-gold": {
        primary: "#0f172a",
        headBg: "#0f172a",
        headFg: "#f8e3a3",
        secBg: "#fef9e7",
        grandBg: "#0f172a",
        grandFg: "#f8e3a3",
        accent: "#c59b27",
      },
      "crimson-fdi": {
        primary: "#991b1b",
        headBg: "#991b1b",
        headFg: "#ffffff",
        secBg: "#fee2e2",
        grandBg: "#991b1b",
        grandFg: "#ffffff",
        accent: "#991b1b",
      },
      "tech-blueprint": {
        primary: "#0c4a6e",
        headBg: "#0c4a6e",
        headFg: "#e0f2fe",
        secBg: "#e0f2fe",
        grandBg: "#0c4a6e",
        grandFg: "#ffffff",
        accent: "#0284c7",
      },
      "minimal-mono": {
        primary: "#111827",
        headBg: "#ffffff",
        headFg: "#111827",
        secBg: "#f3f4f6",
        grandBg: "#ffffff",
        grandFg: "#111827",
        accent: "#111827",
      },
      "emerald-teal": {
        primary: "#0f766e",
        headBg: "#0f766e",
        headFg: "#ffffff",
        secBg: "#ccfbf1",
        grandBg: "#0f766e",
        grandFg: "#ffffff",
        accent: "#14b8a6",
      },
      "royal-indigo": {
        primary: "#312e81",
        headBg: "#312e81",
        headFg: "#ffffff",
        secBg: "#e0e7ff",
        grandBg: "#312e81",
        grandFg: "#ffffff",
        accent: "#4338ca",
      },
      "bronze-heritage": {
        primary: "#78350f",
        headBg: "#78350f",
        headFg: "#fef3c7",
        secBg: "#fef3c7",
        grandBg: "#78350f",
        grandFg: "#fef3c7",
        accent: "#b45309",
      },
      "slate-sidebar": {
        primary: "#0f172a",
        headBg: "#1e293b",
        headFg: "#ffffff",
        secBg: "#f1f5f9",
        grandBg: "#059669",
        grandFg: "#ffffff",
        accent: "#059669",
      },
      "calm-sage": {
        primary: "#4a6b5d",
        headBg: "#eaf1ed",
        headFg: "#233b31",
        secBg: "#f5f9f6",
        grandBg: "#eaf1ed",
        grandFg: "#233b31",
        accent: "#4a6b5d",
      },
      "steel-slate": {
        primary: "#475b70",
        headBg: "#ecf1f6",
        headFg: "#243342",
        secBg: "#f6f9fb",
        grandBg: "#ecf1f6",
        grandFg: "#243342",
        accent: "#475b70",
      },
      "kyoto-washi": {
        primary: "#6b5e4c",
        headBg: "#f3efe7",
        headFg: "#383026",
        secBg: "#faf8f3",
        grandBg: "#f3efe7",
        grandFg: "#383026",
        accent: "#6b5e4c",
      },
      "dusty-navy": {
        primary: "#334e68",
        headBg: "#e8eff5",
        headFg: "#1d3247",
        secBg: "#f5f8fb",
        grandBg: "#e8eff5",
        grandFg: "#1d3247",
        accent: "#334e68",
      },
      "pine-heritage": {
        primary: "#2f5241",
        headBg: "#e8f1ec",
        headFg: "#1d3529",
        secBg: "#f4f9f6",
        grandBg: "#e8f1ec",
        grandFg: "#1d3529",
        accent: "#2f5241",
      },
      "warm-taupe": {
        primary: "#6c584c",
        headBg: "#f2eeeb",
        headFg: "#3a2e27",
        secBg: "#f9f7f5",
        grandBg: "#f2eeeb",
        grandFg: "#3a2e27",
        accent: "#6c584c",
      },
      "mist-celadon": {
        primary: "#3d6b6e",
        headBg: "#e9f2f2",
        headFg: "#203d3f",
        secBg: "#f5fafa",
        grandBg: "#e9f2f2",
        grandFg: "#203d3f",
        accent: "#3d6b6e",
      },
      "charcoal-linen": {
        primary: "#434b54",
        headBg: "#eef0f2",
        headFg: "#22272d",
        secBg: "#f7f8f9",
        grandBg: "#eef0f2",
        grandFg: "#22272d",
        accent: "#434b54",
      },
      "muted-bordeaux": {
        primary: "#6e3b42",
        headBg: "#f5edef",
        headFg: "#3d1f24",
        secBg: "#fbf7f8",
        grandBg: "#f5edef",
        grandFg: "#3d1f24",
        accent: "#6e3b42",
      },
      "nordic-moss": {
        primary: "#55604e",
        headBg: "#eef1ea",
        headFg: "#2d3528",
        secBg: "#f7f9f5",
        grandBg: "#eef1ea",
        grandFg: "#2d3528",
        accent: "#55604e",
      },
    };
    const themeColors = themeColorsMap[tpl] || themeColorsMap["executive"];

    const [logoDataUrl, stampDataUrl, wmDataUrl] = await Promise.all([
      fetchImageAsDataUrl("/assets/kkvn_logo.jpg"),
      fetchImageAsDataUrl(stampImgPath),
      showWatermark
        ? getTransparentWatermarkDataUrl(wmOpacity)
        : Promise.resolve(null),
    ]);

    const rendered = buildRenderedQuoteRows(q);
    let itemsRowsWord = "";
    rendered.rows.forEach((r) => {
      if (r.kind === "sec_header") {
        itemsRowsWord += `
          <tr>
            <td colspan="7" style="border:1pt solid #000; padding:4pt 6pt; font-weight:bold; background:#f2f4f8;">
              ${esc(r.title)}
            </td>
          </tr>
        `;
      } else if (r.kind === "system_header") {
        itemsRowsWord += `
          <tr>
            <td style="border:1pt solid #000; padding:3.5pt 4pt; text-align:center; font-weight:bold; background:#e8eef7; color:#1f3864;">
              ${esc(r.stt || "")}
            </td>
            <td colspan="6" style="border:1pt solid #000; padding:3.5pt 6pt; font-weight:bold; background:#e8eef7; color:#1f3864;">
              ${esc(r.title || "")}
            </td>
          </tr>
        `;
      } else if (r.kind === "item") {
        const isSysHdr = r.rowClass === "system-header-row";
        const rowBorder = isSysHdr
          ? "border:1pt solid #000;"
          : "border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none;";
        const bgRow = isSysHdr
          ? "background:#e8eef7; color:#1f3864;"
          : r.rowClass === "group-parent-row" ||
              r.rowClass === "bundle-section-row"
            ? "background:#f1f5f9;"
            : r.band === "even"
              ? "background:#f8fafc;"
              : "background:#ffffff;";
        const padV = r.hasDetails
          ? "padding-top:5pt; padding-bottom:2pt;"
          : "padding-top:5pt; padding-bottom:5pt;";
        itemsRowsWord += `
          <tr>
            <td style="${rowBorder} ${padV} padding-left:4pt; padding-right:4pt; text-align:center; font-weight:bold; vertical-align:top; ${bgRow}">${esc(r.stt)}</td>
            <td style="${rowBorder} ${padV} padding-left:6pt; padding-right:6pt; font-weight:bold; vertical-align:top; ${bgRow}">${esc(r.title)}</td>
            <td style="${rowBorder} ${padV} padding-left:4pt; padding-right:4pt; text-align:center; vertical-align:top; ${bgRow}">${esc(r.unit)}</td>
            <td style="${rowBorder} ${padV} padding-left:4pt; padding-right:4pt; text-align:center; vertical-align:top; ${bgRow}">${esc(r.qty)}</td>
            <td style="${rowBorder} ${padV} padding-left:6pt; padding-right:6pt; text-align:right; vertical-align:top; ${bgRow}">${r.hidePrices ? "" : fmtPdfNum(r.unitPrice)}</td>
            <td style="${rowBorder} ${padV} padding-left:6pt; padding-right:6pt; text-align:right; font-weight:bold; vertical-align:top; ${bgRow}">${r.hidePrices ? "" : fmtPdfNum(r.totalPrice)}</td>
            <td style="${rowBorder} ${padV} padding-left:4pt; padding-right:4pt; text-align:center; font-weight:bold; vertical-align:top; ${bgRow}">${esc(r.remark || "")}</td>
          </tr>
        `;
      } else if (r.kind === "spec_line") {
        const padLeft = r.indentLevel >= 2 ? "24pt" : "16pt";
        const bgRow =
          r.band === "even" ? "background:#f8fafc;" : "background:#ffffff;";
        const padB = r.isLastDetail ? "5pt" : "1.5pt";
        itemsRowsWord += `
          <tr>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; padding:1.5pt 4pt ${padB} 4pt; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; padding:1.5pt 6pt ${padB} ${padLeft}; color:#475569; font-size:9pt; ${bgRow}">${esc(r.text)}</td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
          </tr>
        `;
      } else if (r.kind === "sub_line") {
        const padLeft = r.indentLevel >= 2 ? "22pt" : "10pt";
        const bgRow =
          r.band === "even" ? "background:#f8fafc;" : "background:#ffffff;";
        const padB = r.isLastDetail ? "5pt" : "1.5pt";
        itemsRowsWord += `
          <tr>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; padding:1.5pt 4pt ${padB} 4pt; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; padding:1.5pt 6pt ${padB} ${padLeft}; color:#334155; font-size:9pt; ${bgRow}">
              <span>${esc(r.text)}</span>
              ${r.rightText ? `<span style="float:right; font-weight:bold;"> &nbsp;&nbsp; ${esc(r.rightText)}</span>` : ""}
            </td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; ${bgRow}"></td>
            <td style="border-left:1pt solid #000; border-right:1pt solid #000; border-top:none; border-bottom:none; padding:1.5pt 4pt ${padB} 4pt; text-align:center; font-weight:bold; ${bgRow}">${esc(r.remark || "")}</td>
          </tr>
        `;
      } else if (r.kind === "subtotal") {
        const subBg = r.isSubSystem ? "#eef2f7" : "#f8fafc";
        const subColor = r.isSubSystem ? "color:#1f3864;" : "";
        itemsRowsWord += `
          <tr>
            <td colspan="5" style="border:1pt solid #000; padding:4pt 8pt; text-align:center; font-weight:bold; background:${subBg}; ${subColor}">
              ${esc(r.label || "TOTAL")}
            </td>
            <td style="border:1pt solid #000; padding:4pt 6pt; text-align:right; font-weight:bold; background:${subBg}; ${subColor}">
              ${fmtPdfNum(r.amount)}
            </td>
            <td style="border:1pt solid #000; background:${subBg};"></td>
          </tr>
        `;
      }
    });

    const anySecSubtotal = rendered.showBeforeTaxInSummary;

    const rawNo = String(q.quote_number || "");
    const mNo = rawNo.match(/^(\d{4}-\d{3})-(\d{2})$/);
    const qNoHtml = mNo
      ? `<strong>${esc(mNo[1])}-<span style="color:#c00000;">${esc(mNo[2])}</span></strong>`
      : `<strong>${esc(rawNo)}</strong>`;

    const wordHtml = `\ufeff<html xmlns:v="urn:schemas-microsoft-com:vml"
xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(q.quote_number)} - ${esc(q.customer_name)}</title>
<!--[if gte mso 9]>
<xml>
  <w:WordDocument>
    <w:View>Print</w:View>
    <w:Zoom>100</w:Zoom>
    <w:DoNotOptimizeForBrowser/>
  </w:WordDocument>
</xml>
<![endif]-->
<style>
  @page WordSection1 {
    size: 210mm 297mm;
    margin: 10mm 10mm 10mm 10mm;
    mso-header-margin: 5mm;
    mso-footer-margin: 5mm;
    ${showWatermark && wmDataUrl ? "mso-header: h1;" : ""}
  }
  div.WordSection1 { page: WordSection1; }
  table#kkvnWordHdrTbl {
    margin: 0in 0in 0in 900in;
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
  body {
    font-family: "Times New Roman", "MS Mincho", serif;
    font-size: 10pt;
    color: #000000;
  }
  table { border-collapse: collapse; }
</style>
</head>
<body>
${
  showWatermark && wmDataUrl
    ? `
<table id="kkvnWordHdrTbl" border="0" cellspacing="0" cellpadding="0">
  <tr><td>
    <div style="mso-element:header" id="h1">
      <p class="MsoHeader" style="margin:0;line-height:1pt;font-size:1pt;">
        <!--[if gte vml 1]>
        <v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f">
          <v:stroke joinstyle="miter"/>
          <v:formulas>
            <v:f eqn="if lineDrawn pixelLineWidth 0"/>
            <v:f eqn="sum @0 1 0"/>
            <v:f eqn="sum 0 0 @1"/>
            <v:f eqn="prod @2 1 2"/>
            <v:f eqn="prod @3 21600 pixelWidth"/>
            <v:f eqn="prod @3 21600 pixelHeight"/>
            <v:f eqn="sum @0 0 1"/>
            <v:f eqn="prod @6 1 2"/>
            <v:f eqn="prod @7 21600 pixelWidth"/>
            <v:f eqn="sum @8 21600 0"/>
            <v:f eqn="prod @7 21600 pixelHeight"/>
            <v:f eqn="sum @10 21600 0"/>
          </v:formulas>
          <v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/>
          <o:lock v:ext="edit" aspectratio="t"/>
        </v:shapetype>
        <v:shape id="PowerPlusWaterMarkObject1" o:spid="_x0000_s2049" type="#_x0000_t75"
          style="position:absolute;left:0;text-align:left;margin-left:0;margin-top:0;width:${wmSizePt}pt;height:${wmHeightPt}pt;z-index:-251658240;mso-wrap-edited:f;mso-position-horizontal:center;mso-position-horizontal-relative:page;mso-position-vertical:center;mso-position-vertical-relative:page"
          o:allowincell="f">
          <v:imagedata src="${wmDataUrl}" o:title="KKVN Watermark"/>
        </v:shape>
        <![endif]-->
      </p>
    </div>
  </td></tr>
</table>
`
    : ""
}
<div class="WordSection1" style="${tpl === "japanese-jis" ? "border:2.25pt double #111827; padding:10pt;" : ""}">
  <!-- TOP HEADER -->
  <table width="100%" style="margin-bottom:6pt; border-top:3pt solid ${themeColors.primary}; padding-top:4pt;">
    <tr>
      <td width="28%" valign="top">
        ${logoDataUrl ? `<img src="${logoDataUrl}" width="115" height="36" alt="KKVN"><br>` : ""}
        <div style="font-size:10.5pt; margin-top:2pt;">${qNoHtml}</div>
      </td>
      <td width="44%" valign="middle" align="center">
        <div style="font-size:16pt; font-weight:bold; letter-spacing:0.5pt; color:${themeColors.primary};">${esc(q.doc_title || "御見積 BÁO GIÁ")}</div>
      </td>
      <td width="28%" valign="bottom" align="right" style="font-size:10pt; font-weight:bold; color:#b91c1c;">
        ${esc(formatDateDMY(q.quote_date))}
      </td>
    </tr>
  </table>

  <!-- CUSTOMER & COMPANY PARTY INFO -->
  <table width="100%" style="margin-bottom:8pt;">
    <tr>
      <td width="49%" valign="top" style="padding-right:10pt;">
        <div style="color:#c00000; font-weight:bold; font-size:10.5pt; border-bottom:1.5pt solid #000; padding-bottom:2pt; margin-bottom:4pt;">
          ${esc(q.customer_name)}
        </div>
        <div style="margin-bottom:2pt;"><strong>住所 Địa chỉ:</strong> ${esc(q.customer_address || "")}</div>
        <div style="margin-bottom:2pt;"><strong>電話番号 Điện thoại:</strong> ${esc(q.customer_phone || "")}</div>
        <div style="margin-bottom:2pt;"><strong>連絡先 Liên hệ:</strong> ${esc(q.customer_contact || "")}</div>
      </td>
      <td width="2%"></td>
      <td width="49%" valign="top" style="padding-left:10pt;">
        <div style="color:#1f3864; font-weight:bold; font-size:11pt; border-bottom:1.5pt solid #000; padding-bottom:2pt; margin-bottom:4pt;">
          KYOWA KAKO VIET NAM CO., LTD
        </div>
        <div style="margin-bottom:2pt;"><strong>住所 Địa chỉ:</strong> ${esc(q.kkvn_address || "")}</div>
        <div style="margin-bottom:2pt;"><strong>承認者 Người duyệt:</strong> <em><strong>${esc(q.approver_name)} ${esc(q.approver_phone)}</strong></em></div>
        <div style="margin-bottom:2pt;"><strong>担当者 Người đảm trách:</strong> <em><strong>${esc(q.pic_name)} ${esc(q.pic_phone)}</strong></em></div>
      </td>
    </tr>
  </table>

  <!-- PROJECT META -->
  <table width="100%" style="margin-bottom:8pt; font-size:10pt;">
    <tr>
      <td width="24%" style="padding:1.5pt 0;"><strong>プロジェクト Dự Án :</strong></td>
      <td width="76%" style="padding:1.5pt 0;"><strong>${esc(q.project_name || "")}</strong></td>
    </tr>
    <tr>
      <td style="padding:1.5pt 0;"><strong>設置先 Nơi lắp đặt :</strong></td>
      <td style="padding:1.5pt 0;">${esc(q.install_location || "")}</td>
    </tr>
    <tr>
      <td style="padding:1.5pt 0;"><strong>納期 Thời gian đặt hàng :</strong></td>
      <td style="padding:1.5pt 0;"><strong>${esc(q.lead_time_days || 180)}</strong> &nbsp; 日間 ${esc(q.lead_time_note || "Ngày (kể từ ngày nhận cọc)")}</td>
    </tr>
  </table>

  <!-- ITEMS TABLE -->
  <table width="100%" style="border:1.5pt solid ${themeColors.primary}; font-size:9.5pt;">
    <thead>
      <tr style="background:${themeColors.headBg}; color:${themeColors.headFg};">
        <th width="6%" style="border:1pt solid ${themeColors.primary}; padding:4pt 2pt; text-align:center; color:${themeColors.headFg};">番号<br>STT</th>
        <th width="42%" style="border:1pt solid ${themeColors.primary}; padding:4pt 4pt; text-align:center; color:${themeColors.headFg};">明細<br>Chi Tiết</th>
        <th width="9%" style="border:1pt solid ${themeColors.primary}; padding:4pt 2pt; text-align:center; color:${themeColors.headFg};">単位<br>Đơn Vị</th>
        <th width="6%" style="border:1pt solid ${themeColors.primary}; padding:4pt 2pt; text-align:center; color:${themeColors.headFg};">数<br>SL</th>
        <th width="12%" style="border:1pt solid ${themeColors.primary}; padding:4pt 4pt; text-align:center; color:${themeColors.headFg};">単価<br>Đơn giá</th>
        <th width="13%" style="border:1pt solid ${themeColors.primary}; padding:4pt 4pt; text-align:center; color:${themeColors.headFg};">金額(VND)<br>Thành Tiền</th>
        <th width="12%" style="border:1pt solid ${themeColors.primary}; padding:4pt 2pt; text-align:center; color:${themeColors.headFg};">備考<br>Ghi Chú</th>
      </tr>
    </thead>
    <tbody>
      ${itemsRowsWord}
    </tbody>
  </table>

  <!-- SUMMARY TOTALS -->
  <table width="100%" style="margin-bottom:10pt; font-size:10pt;">
    ${
      anySecSubtotal
        ? `
      <tr>
        <td width="75%" style="border:1pt solid #000; padding:4pt 8pt; text-align:center; font-weight:bold;">
          ${esc(t.total_label_before_tax || "Total (A) + (B) - Before TAX")}
        </td>
        <td width="13%" style="border:1pt solid #000; padding:4pt 6pt; text-align:right; font-weight:bold;">
          ${fmtPdfNum(q.subtotal_before_tax)}
        </td>
        <td width="12%" style="border:1pt solid #000;"></td>
      </tr>
    `
        : ""
    }
    <tr>
      <td width="75%" style="border:1pt solid #000; padding:4pt 8pt; text-align:center; font-weight:bold;">
        TAX VAT &nbsp;&nbsp;&nbsp; ${Number(q.vat_percent || 0)}%
      </td>
      <td width="13%" style="border:1pt solid #000; padding:4pt 6pt; text-align:right; font-weight:bold;">
        ${q.vat_amount > 0 ? fmtPdfNum(q.vat_amount) : "-"}
      </td>
      <td width="12%" style="border:1pt solid #000;"></td>
    </tr>
    <tr>
      <td width="75%" style="border:1pt solid #000; padding:4pt 8pt; text-align:center; font-weight:bold; background:#f0fdf4;">
        Total - After TAX
      </td>
      <td width="13%" style="border:1pt solid #000; padding:4pt 6pt; text-align:right; font-weight:bold; font-size:10.5pt; background:#f0fdf4;">
        ${fmtPdfNum(q.total_after_tax)}
      </td>
      <td width="12%" style="border:1pt solid #000; background:#f0fdf4;"></td>
    </tr>
  </table>

  <!-- FOOTER NOTES & STAMP -->
  <table width="100%" style="font-size:9.5pt;">
    <tr>
      <td width="64%" valign="top">
        <div style="font-weight:bold; margin-bottom:4pt;">記 Ghi chú</div>
        <div style="margin-bottom:3pt;">
          <strong>①</strong> Thời hạn báo giá : <strong>${esc(t.validity_days ?? 30)}</strong> ngày<br>
          &nbsp;&nbsp;&nbsp;&nbsp;見積の有効期限 : <strong>${esc(t.validity_days ?? 30)}</strong> 日間
        </div>
        <div style="margin-bottom:3pt;">
          ${(() => {
            const dpW = resolveDeliveryPlace(t);
            return `<strong>②</strong> Địa điểm giao hàng : ${esc(dpW.vi)}${dpW.jp ? `<br>&nbsp;&nbsp;&nbsp;&nbsp;Delivery先 : ${esc(dpW.jp)}` : ""}`;
          })()}
        </div>
        <div style="margin-bottom:3pt;">
          <strong>③</strong> Thời gian giao hàng : <strong>${esc(t.delivery_days ?? q.lead_time_days ?? 180)}</strong> Ngày (Tính từ khi nhận cọc)<br>
          &nbsp;&nbsp;&nbsp;&nbsp;納期日.月.年 : <strong>${esc(t.delivery_days ?? q.lead_time_days ?? 180)}</strong> 日間 (頭金を受けてから)
        </div>
        <div style="margin-bottom:3pt;">
          <strong>④</strong> Thời hạn bảo hành : <strong>${esc(t.warranty_months ?? 12)}</strong> Tháng (Tính từ khi giao hàng)<br>
          &nbsp;&nbsp;&nbsp;&nbsp;保証期間は設置後: <strong>${esc(t.warranty_months ?? 12)}</strong> か月（設置後から計算）
        </div>
        <div style="margin-bottom:3pt; ${t.note_5_highlight ? "color:#c00000; font-weight:bold;" : ""}">
          <strong>⑤</strong> ${esc(t.note_5_vi || "").replace(/\n/g, "<br>&nbsp;&nbsp;&nbsp;&nbsp;")}
        </div>
        <div style="margin-bottom:3pt;">
          <strong>⑥</strong> Phương pháp thanh toán 支払方法 :<br>
          ${(t.payment_lines || []).map((pl) => `&nbsp;&nbsp;&nbsp;&nbsp;${esc(pl)}`).join("<br>")}
        </div>
        <div style="margin-bottom:6pt;">
          <strong>⑦</strong> Thông tin tài khoản 記銀行口座<br>
          &nbsp;&nbsp;&nbsp;&nbsp;Tên tài khoản 口座名義 : ${esc(t.bank_account_name_vi || "KYOWA KAKO VIETNAM CO.,LTD")}<br>
          &nbsp;&nbsp;&nbsp;&nbsp;Số tài khoản 口座番号 : <strong>${esc(t.bank_account_no || "3680022466")}</strong><br>
          &nbsp;&nbsp;&nbsp;&nbsp;Ngân hàng 銀行名 : ${esc(t.bank_name_vi || "BIDV Bank - Tan Binh Branch, HCMC")}
        </div>

        <table width="260" style="border:1.2pt solid #000; margin-top:4pt;">
          <tr>
            <td style="padding:4pt 6pt 38pt 6pt; font-weight:bold;">
              見積承認 Duyệt giá báo &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; / &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; /
            </td>
          </tr>
        </table>
      </td>
      <td width="36%" valign="top" align="center" style="padding-top:12pt;">
        <div style="font-weight:bold; margin-bottom:6pt;">営業部 Phòng Kinh Doanh</div>
        ${
          stampInfo.mode === "small"
            ? `
          ${stampDataUrl ? `<img src="${stampDataUrl}" width="78" height="78" alt="Small Seal"><br>` : '<div style="height:56pt;"></div>'}
          <div style="font-size:8.5pt; font-style:italic; color:#334155; margin-top:4pt;">${esc(stampInfo.signerTitle || "Người lập báo giá")}</div>
          <div style="font-weight:bold; font-size:9.5pt; margin-top:2pt;">${esc(stampInfo.signerName || "")}</div>
        `
            : stampInfo.mode === "standard"
              ? `
          ${stampDataUrl ? `<img src="${stampDataUrl}" width="175" alt="Official Stamp"><br>` : '<div style="height:95pt;"></div>'}
          ${
            q.stamp_type === "tayninh" || q.stamp_type === "none"
              ? `
            <div style="font-weight:bold; font-size:10.5pt; margin-top:4pt;">${esc(stampInfo.signerName || q.signer_name || "NGUYỄN BẢO TRƯỜNG")}</div>
          `
              : ""
          }
        `
              : '<div style="height:95pt;"></div>'
        }
      </td>
    </tr>
  </table>
</div>
</body>
</html>`;

    const blob = new Blob([wordHtml], {
      type: "application/msword;charset=utf-8",
    });
    const filename = makeSafeFileName(q, "doc");
    triggerBlobDownload(blob, filename);
    toast(`Đã xuất file Word: ${filename}`);
  }

  // --- Pure-JS OpenXML (.xlsx) Generator for Active Quotation ---
  function createStoreZipBuffer(filesMap) {
    const enc = new TextEncoder();
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    function crc32(bytes) {
      let c = 0xffffffff;
      for (let i = 0; i < bytes.length; i++) {
        c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    }

    const entries = Object.keys(filesMap).map((name) => {
      const nameBytes = enc.encode(name);
      const dataBytes =
        typeof filesMap[name] === "string"
          ? enc.encode(filesMap[name])
          : filesMap[name];
      const crc = crc32(dataBytes);
      return { nameBytes, dataBytes, crc };
    });

    let localSize = 0;
    let centralSize = 0;
    entries.forEach((e) => {
      localSize += 30 + e.nameBytes.length + e.dataBytes.length;
      centralSize += 46 + e.nameBytes.length;
    });

    const out = new Uint8Array(localSize + centralSize + 22);
    const view = new DataView(out.buffer);
    let localOffset = 0;
    let centralOffset = localSize;

    entries.forEach((e) => {
      const myLocalOffset = localOffset;
      // Local file header
      view.setUint32(localOffset, 0x04034b50, true);
      view.setUint16(localOffset + 4, 20, true);
      view.setUint16(localOffset + 6, 0x0800, true); // UTF-8 flag
      view.setUint16(localOffset + 8, 0, true); // STORE (no compression)
      view.setUint16(localOffset + 10, 0, true);
      view.setUint16(localOffset + 12, 0x5421, true);
      view.setUint32(localOffset + 14, e.crc, true);
      view.setUint32(localOffset + 18, e.dataBytes.length, true);
      view.setUint32(localOffset + 22, e.dataBytes.length, true);
      view.setUint16(localOffset + 26, e.nameBytes.length, true);
      view.setUint16(localOffset + 28, 0, true);
      out.set(e.nameBytes, localOffset + 30);
      out.set(e.dataBytes, localOffset + 30 + e.nameBytes.length);
      localOffset += 30 + e.nameBytes.length + e.dataBytes.length;

      // Central directory header
      view.setUint32(centralOffset, 0x02014b50, true);
      view.setUint16(centralOffset + 4, 20, true);
      view.setUint16(centralOffset + 6, 20, true);
      view.setUint16(centralOffset + 8, 0x0800, true);
      view.setUint16(centralOffset + 10, 0, true);
      view.setUint16(centralOffset + 12, 0, true);
      view.setUint16(centralOffset + 14, 0x5421, true);
      view.setUint32(centralOffset + 16, e.crc, true);
      view.setUint32(centralOffset + 20, e.dataBytes.length, true);
      view.setUint32(centralOffset + 24, e.dataBytes.length, true);
      view.setUint16(centralOffset + 28, e.nameBytes.length, true);
      view.setUint16(centralOffset + 30, 0, true);
      view.setUint16(centralOffset + 32, 0, true);
      view.setUint16(centralOffset + 34, 0, true);
      view.setUint16(centralOffset + 36, 0, true);
      view.setUint32(centralOffset + 38, 0, true);
      view.setUint32(centralOffset + 42, myLocalOffset, true);
      out.set(e.nameBytes, centralOffset + 46);
      centralOffset += 46 + e.nameBytes.length;
    });

    // End of central directory record
    view.setUint32(centralOffset, 0x06054b50, true);
    view.setUint16(centralOffset + 4, 0, true);
    view.setUint16(centralOffset + 6, 0, true);
    view.setUint16(centralOffset + 8, entries.length, true);
    view.setUint16(centralOffset + 10, entries.length, true);
    view.setUint32(centralOffset + 12, centralSize, true);
    view.setUint32(centralOffset + 16, localSize, true);
    view.setUint16(centralOffset + 20, 0, true);

    return out;
  }

  function xmlEsc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function exportActiveQuoteToExcel() {
    const q = state.activeQuote;
    if (!q) {
      toast("Chưa có báo giá nào đang mở để xuất Excel.");
      return;
    }
    const ok = await verifyServerExportPermission(q, "excel");
    if (!ok) return;
    recalcActiveQuoteTotals();
    const t = q.terms || {};
    const stampInfo = getQuoteStampAndSigner(q);

    // Style indices in xl/styles.xml:
    // 0: default (10.5pt Times New Roman)
    // 1: Doc Title (16pt Bold Center)
    // 2: Quote No / Date (10.5pt Bold)
    // 3: Customer Name (11pt Bold Red #C00000, bottom medium border)
    // 4: Company Name (11pt Bold Navy #1F3864, bottom medium border)
    // 5: Normal Left
    // 6: Bold Left
    // 7: Table Header (10pt Bold Center Wrap, thin border, #E8EEF7 fill)
    // 8: Section Header (10.5pt Bold Left, thin border, #F2F4F8 fill)
    // 9: Item Center (STT, Unit, Qty, thin border)
    // 10: Item Bold Left Wrap (Main Name, thin border)
    // 11: Item Normal Left Wrap (Sub-line / Specs, thin border)
    // 12: Item Number #,##0 (Unit price, thin border)
    // 13: Item Bold Number #,##0 (Total price, thin border)
    // 14: Item Bold Center (Remark, thin border)
    // 15: Subtotal Label (10.5pt Bold Center, thin border, #F8FAFC fill)
    // 16: Subtotal Number #,##0 (10.5pt Bold Right, thin border, #F8FAFC fill)
    // 17: Grand Total After Tax Label (11pt Bold Center, thin border, #E2EFDA fill)
    // 18: Grand Total After Tax Number #,##0 (11pt Bold Right, thin border, #E2EFDA fill)
    // 19: Approval Box (10pt Bold, medium border)

    const rows = [];
    const merges = [];
    function addRow(cellsObj, height = null) {
      const rNum = rows.length + 1;
      rows.push({ rNum, cells: cellsObj, height });
      return rNum;
    }

    // Row 1: Quote No | Title | Date
    addRow(
      {
        A: { v: q.quote_number || "", s: 2 },
        B: { v: q.doc_title || "御見積 BÁO GIÁ", s: 1 },
        G: { v: formatDateDMY(q.quote_date), s: 2 },
      },
      28,
    );
    merges.push("B1:F1");

    // Row 2: Blank spacer
    addRow({}, 10);

    // Rows 3-6: Customer & KKVN Party Info
    const rCust = addRow(
      {
        A: { v: q.customer_name || "", s: 3 },
        B: { v: "", s: 3 },
        D: { v: "KYOWA KAKO VIET NAM CO., LTD", s: 4 },
        E: { v: "", s: 4 },
        F: { v: "", s: 4 },
        G: { v: "", s: 4 },
      },
      20,
    );
    merges.push(`A${rCust}:B${rCust}`, `D${rCust}:G${rCust}`);

    const rAddr = addRow(
      {
        A: { v: `住所 Địa chỉ: ${q.customer_address || ""}`, s: 5 },
        D: { v: `住所 Địa chỉ: ${q.kkvn_address || ""}`, s: 5 },
      },
      18,
    );
    merges.push(`A${rAddr}:B${rAddr}`, `D${rAddr}:G${rAddr}`);

    const rPhone = addRow(
      {
        A: { v: `電話番号 Điện thoại: ${q.customer_phone || ""}`, s: 5 },
        D: {
          v: `承認者 Người duyệt: ${q.approver_name || ""} ${q.approver_phone || ""}`,
          s: 6,
        },
      },
      18,
    );
    merges.push(`A${rPhone}:B${rPhone}`, `D${rPhone}:G${rPhone}`);

    const rContact = addRow(
      {
        A: { v: `連絡先 Liên hệ: ${q.customer_contact || ""}`, s: 5 },
        D: {
          v: `担当者 Người đảm trách: ${q.pic_name || ""} ${q.pic_phone || ""}`,
          s: 6,
        },
      },
      18,
    );
    merges.push(`A${rContact}:B${rContact}`, `D${rContact}:G${rContact}`);

    addRow({}, 8);

    // Project meta lines
    const rProj = addRow(
      {
        A: { v: "プロジェクト Dự Án :", s: 6 },
        B: { v: q.project_name || "", s: 6 },
      },
      18,
    );
    merges.push(`B${rProj}:G${rProj}`);

    const rLoc = addRow(
      {
        A: { v: "設置先 Nơi lắp đặt :", s: 5 },
        B: { v: q.install_location || "", s: 5 },
      },
      18,
    );
    merges.push(`B${rLoc}:G${rLoc}`);

    const rLead = addRow(
      {
        A: { v: "納期 Thời gian đặt hàng :", s: 5 },
        B: {
          v: `${q.lead_time_days || 180} 日間 ${q.lead_time_note || "Ngày (kể từ ngày nhận cọc)"}`,
          s: 6,
        },
      },
      18,
    );
    merges.push(`B${rLead}:G${rLead}`);

    addRow({}, 8);

    // Table Header
    addRow(
      {
        A: { v: "番号 / STT", s: 7 },
        B: { v: "明細 / Chi Tiết", s: 7 },
        C: { v: "単位 / Đơn Vị", s: 7 },
        D: { v: "数 / SL", s: 7 },
        E: { v: "単価 / Đơn giá", s: 7 },
        F: { v: "金額(VND) / Thành Tiền", s: 7 },
        G: { v: "備考 / Ghi Chú", s: 7 },
      },
      26,
    );

    // Items & Sections (Đồng bộ 4 chế độ hiển thị giá & 2 mức thông số với Bản in / Word)
    const renderedXlsx = buildRenderedQuoteRows(q);
    renderedXlsx.rows.forEach((r) => {
      if (r.kind === "sec_header") {
        const rSec = addRow(
          {
            A: { v: r.title, s: 8 },
            B: { v: "", s: 8 },
            C: { v: "", s: 8 },
            D: { v: "", s: 8 },
            E: { v: "", s: 8 },
            F: { v: "", s: 8 },
            G: { v: "", s: 8 },
          },
          20,
        );
        merges.push(`A${rSec}:G${rSec}`);
      } else if (r.kind === "system_header") {
        const rSys = addRow(
          {
            A: { v: r.stt || "", s: 7 },
            B: { v: r.title || "", s: 8 },
            C: { v: "", s: 8 },
            D: { v: "", s: 8 },
            E: { v: "", s: 8 },
            F: { v: "", s: 8 },
            G: { v: "", s: 8 },
          },
          20,
        );
        merges.push(`B${rSys}:G${rSys}`);
      } else if (r.kind === "item") {
        const isEven = r.band === "even";
        const sCtr = isEven ? 20 : 9;
        const sName = isEven ? 21 : 10;
        const sUnitP = isEven ? 23 : 12;
        const sTotP = isEven ? 24 : 13;
        const sRem = isEven ? 25 : 14;
        addRow(
          {
            A: { v: r.stt || "", s: sCtr },
            B: { v: r.title || "", s: sName },
            C: { v: r.unit || "", s: sCtr },
            D: { v: Number(r.qty || 1), t: "n", s: sCtr },
            E: r.hidePrices
              ? { v: "", s: sUnitP }
              : { v: Number(r.unitPrice || 0), t: "n", s: sUnitP },
            F: r.hidePrices
              ? { v: "", s: sTotP }
              : { v: Number(r.totalPrice || 0), t: "n", s: sTotP },
            G: { v: r.remark || "", s: sRem },
          },
          22,
        );
      } else if (r.kind === "spec_line") {
        const isEven = r.band === "even";
        const sCtr = isEven ? 20 : 9;
        const sSub = isEven ? 22 : 11;
        const sUnitP = isEven ? 23 : 12;
        const sTotP = isEven ? 24 : 13;
        const sRem = isEven ? 25 : 14;
        const indent = r.indentLevel >= 2 ? "      " : "   ";
        addRow(
          {
            A: { v: "", s: sCtr },
            B: { v: `${indent}${r.text}`, s: sSub },
            C: { v: "", s: sCtr },
            D: { v: "", s: sCtr },
            E: { v: "", s: sUnitP },
            F: { v: "", s: sTotP },
            G: { v: "", s: sRem },
          },
          18,
        );
      } else if (r.kind === "sub_line") {
        const isEven = r.band === "even";
        const sCtr = isEven ? 20 : 9;
        const sSub = isEven ? 22 : 11;
        const sUnitP = isEven ? 23 : 12;
        const sTotP = isEven ? 24 : 13;
        const sRem = isEven ? 25 : 14;
        const indent = r.indentLevel >= 2 ? "      " : "   ";
        const subText = r.rightText
          ? `${indent}${r.text}   (${r.rightText})`
          : `${indent}${r.text}`;
        addRow(
          {
            A: { v: "", s: sCtr },
            B: { v: subText, s: sSub },
            C: { v: "", s: sCtr },
            D: { v: "", s: sCtr },
            E: { v: "", s: sUnitP },
            F: { v: "", s: sTotP },
            G: { v: r.remark || "", s: sRem },
          },
          18,
        );
      } else if (r.kind === "subtotal") {
        const rSub = addRow(
          {
            A: { v: r.label || "TOTAL", s: 15 },
            B: { v: "", s: 15 },
            C: { v: "", s: 15 },
            D: { v: "", s: 15 },
            E: { v: "", s: 15 },
            F: { v: Number(r.amount || 0), t: "n", s: 16 },
            G: { v: "", s: 15 },
          },
          20,
        );
        merges.push(`A${rSub}:E${rSub}`);
      }
    });

    // Summary Rows
    if (renderedXlsx.showBeforeTaxInSummary) {
      const rPre = addRow(
        {
          A: {
            v: t.total_label_before_tax || "Total (A) + (B) - Before TAX",
            s: 15,
          },
          B: { v: "", s: 15 },
          C: { v: "", s: 15 },
          D: { v: "", s: 15 },
          E: { v: "", s: 15 },
          F: { v: Number(q.subtotal_before_tax || 0), t: "n", s: 16 },
          G: { v: "", s: 15 },
        },
        20,
      );
      merges.push(`A${rPre}:E${rPre}`);
    }

    const rVat = addRow(
      {
        A: { v: `TAX VAT   ${Number(q.vat_percent || 0)}%`, s: 15 },
        B: { v: "", s: 15 },
        C: { v: "", s: 15 },
        D: { v: "", s: 15 },
        E: { v: "", s: 15 },
        F: { v: Number(q.vat_amount || 0), t: "n", s: 16 },
        G: { v: "", s: 15 },
      },
      20,
    );
    merges.push(`A${rVat}:E${rVat}`);

    const rPost = addRow(
      {
        A: { v: "Total - After TAX", s: 17 },
        B: { v: "", s: 17 },
        C: { v: "", s: 17 },
        D: { v: "", s: 17 },
        E: { v: "", s: 17 },
        F: { v: Number(q.total_after_tax || 0), t: "n", s: 18 },
        G: { v: "", s: 17 },
      },
      22,
    );
    merges.push(`A${rPost}:E${rPost}`);

    addRow({}, 10);

    // Commercial Notes ① -> ⑦ & Sales Dept Signer
    const dpXlsx = resolveDeliveryPlace(t);
    const delPlaceXlsxStr =
      dpXlsx.jp && dpXlsx.jp !== dpXlsx.vi
        ? `${dpXlsx.vi} (${dpXlsx.jp})`
        : dpXlsx.vi;
    const noteLines = [
      `① Thời hạn báo giá (見積の有効期限): ${t.validity_days ?? 30} ngày / 日間`,
      `② Địa điểm giao hàng (Delivery先): ${delPlaceXlsxStr}`,
      `③ Thời gian giao hàng (納期): ${t.delivery_days ?? q.lead_time_days ?? 180} Ngày (Tính từ khi nhận cọc)`,
      `④ Thời hạn bảo hành (保証期間): ${t.warranty_months ?? 12} Tháng (Tính từ khi giao hàng)`,
      `⑤ ${(t.note_5_vi || "").replace(/\n/g, " | ")}`,
      `⑥ Phương pháp thanh toán (支払方法): ${(t.payment_lines || []).join(" ; ")}`,
      `⑦ Tài khoản NH (銀行口座): ${t.bank_account_name_vi || "KYOWA KAKO VIETNAM CO.,LTD"} - STK: ${t.bank_account_no || "3680022466"} (${t.bank_name_vi || "BIDV Bank - Tan Binh Branch, HCMC"})`,
    ];

    const rNoteHead = addRow(
      {
        A: { v: "記 Ghi chú", s: 6 },
        F: { v: "営業部 Phòng Kinh Doanh", s: 26 },
      },
      18,
    );
    merges.push(`A${rNoteHead}:D${rNoteHead}`, `F${rNoteHead}:G${rNoteHead}`);

    noteLines.forEach((nl, idx) => {
      const cells = { A: { v: nl, s: 5 } };
      if (idx === 2 && stampInfo.mode === "small") {
        cells.F = { v: "Người lập báo giá", s: 26 };
      }
      if (idx === 3) {
        cells.F = {
          v: stampInfo.signerName || q.signer_name || "NGUYỄN BẢO TRƯỜNG",
          s: 26,
        };
      }
      const rN = addRow(cells, 18);
      merges.push(`A${rN}:E${rN}`);
      if ((idx === 2 && stampInfo.mode === "small") || idx === 3)
        merges.push(`F${rN}:G${rN}`);
    });

    addRow({}, 6);
    const rApp = addRow(
      {
        A: {
          v: "見積承認 Duyệt giá báo :          /          /          ",
          s: 19,
        },
        B: { v: "", s: 19 },
      },
      32,
    );
    merges.push(`A${rApp}:B${rApp}`);

    // Build sheet1.xml
    const colOrder = ["A", "B", "C", "D", "E", "F", "G"];
    let sheetDataXml = "";
    rows.forEach((row) => {
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : "";
      sheetDataXml += `<row r="${row.rNum}"${htAttr}>`;
      colOrder.forEach((col) => {
        const cell = row.cells[col];
        if (!cell) return;
        const ref = `${col}${row.rNum}`;
        const sAttr = cell.s !== undefined ? ` s="${cell.s}"` : "";
        if (cell.t === "n") {
          sheetDataXml += `<c r="${ref}"${sAttr}><v>${Number(cell.v || 0)}</v></c>`;
        } else {
          sheetDataXml += `<c r="${ref}"${sAttr} t="inlineStr"><is><t>${xmlEsc(cell.v)}</t></is></c>`;
        }
      });
      sheetDataXml += "</row>";
    });

    const mergeXml =
      merges.length > 0
        ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>`
        : "";

    const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <cols>
    <col min="1" max="1" width="9" customWidth="1"/>
    <col min="2" max="2" width="52" customWidth="1"/>
    <col min="3" max="3" width="11" customWidth="1"/>
    <col min="4" max="4" width="8" customWidth="1"/>
    <col min="5" max="5" width="16" customWidth="1"/>
    <col min="6" max="6" width="18" customWidth="1"/>
    <col min="7" max="7" width="16" customWidth="1"/>
  </cols>
  <sheetData>${sheetDataXml}</sheetData>
  ${mergeXml}
  <pageMargins left="0.35" right="0.35" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="7">
    <font><sz val="10.5"/><name val="Times New Roman"/></font>
    <font><b/><sz val="16"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10.5"/><name val="Times New Roman"/></font>
    <font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Times New Roman"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F3864"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><name val="Times New Roman"/></font>
    <font><b/><sz val="11"/><name val="Times New Roman"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF2F4F8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2EFDA"/></patternFill></fill>
  </fills>
  <borders count="5">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <border><left/><right/><top/><bottom style="medium"/><diagonal/></border>
    <border><left style="medium"/><right style="medium"/><top style="medium"/><bottom style="medium"/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="27">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="4" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="4" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="2" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="4" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="4" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="164" fontId="2" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const sheetNameSafe = xmlEsc(
      String(q.quote_number || "Bao_Gia").slice(0, 31),
    );
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${sheetNameSafe}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const zipBytes = createStoreZipBuffer({
      "[Content_Types].xml": contentTypesXml,
      "_rels/.rels": relsXml,
      "xl/workbook.xml": workbookXml,
      "xl/_rels/workbook.xml.rels": wbRelsXml,
      "xl/styles.xml": stylesXml,
      "xl/worksheets/sheet1.xml": sheet1Xml,
    });

    const blob = new Blob([zipBytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const filename = makeSafeFileName(q, "xlsx");
    triggerBlobDownload(blob, filename);
    toast(`Đã xuất file Excel: ${filename}`);
  }

  // ===========================================================================
  // TAB 4: QUẢN LÝ HỒ SƠ BÁO GIÁ & PHÊ DUYỆT
  // ===========================================================================
  function renderQuotesList() {
    const container = document.getElementById("view-quotes");
    if (!container) return;

    const showCost = state.permissions.canViewCost;
    const canApprove = state.permissions.canApproveQuote;
    const canDelete = state.permissions.canDeleteQuote;
    const statusLabels = QUOTE_STATUS_LABELS;
    const showingTrash = Boolean(state.showDeletedTrash);
    const deletedList = state.deletedQuotations || [];
    const sourceList = showingTrash ? deletedList : state.quotations || [];

    const filtered = sourceList.filter((q) => {
      if (
        !showingTrash &&
        state.quoteStatusFilter !== "ALL" &&
        q.status !== state.quoteStatusFilter
      )
        return false;
      if (state.quoteSearch) {
        const s = state.quoteSearch.toLowerCase();
        const ppl = resolveQuotePeople(q);
        const match =
          (q.quote_number || "").toLowerCase().includes(s) ||
          (q.customer_name || "").toLowerCase().includes(s) ||
          (q.project_name || "").toLowerCase().includes(s) ||
          (ppl.creatorName || "").toLowerCase().includes(s) ||
          (ppl.creatorUsername || "").toLowerCase().includes(s) ||
          (ppl.creatorHandle || "").toLowerCase().includes(s) ||
          (ppl.picName || "").toLowerCase().includes(s) ||
          (ppl.picPhone || "").toLowerCase().includes(s) ||
          (ppl.approverName || "").toLowerCase().includes(s) ||
          (ppl.approvedBy || "").toLowerCase().includes(s) ||
          (q.cancelled_reason || "").toLowerCase().includes(s);
        if (!match) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">
              ${showingTrash ? `Thùng Rác — Báo Giá Đã Xóa Mềm (${deletedList.length})` : "Quản Lý Hồ Sơ & Phê Duyệt Báo Giá"}
            </h2>
            <p style="margin:4px 0 0;font-size:12.5px;color:var(--muted)">
              ${
                showingTrash
                  ? "Mọi báo giá đang soạn bị xóa đều được lưu mềm trong cơ sở dữ liệu, ghi lịch sử và có thể khôi phục bất kỳ lúc nào."
                  : state.permissions.canViewAllQuotes
                    ? "Hiển thị toàn bộ báo giá trong hệ thống (bao gồm báo giá Đã hủy & Đã thay thế)."
                    : "Chế độ giới hạn: Chỉ hiển thị các báo giá do bạn tạo hoặc đứng tên phụ trách."
              }
            </p>
          </div>
          <div class="col">
            <input type="text" id="quoteSearchInput" placeholder="Tìm số BG, KH, dự án, người tạo, đảm trách, người duyệt..." value="${esc(state.quoteSearch)}"
                   oninput="App.setQuoteFilter('search', this.value)" style="flex:1 1 250px;">
            ${
              !showingTrash
                ? `
              <select onchange="App.setQuoteFilter('status', this.value)">
                <option value="ALL" ${state.quoteStatusFilter === "ALL" ? "selected" : ""}>Tất cả trạng thái (${state.quotations.length})</option>
                <option value="draft" ${state.quoteStatusFilter === "draft" ? "selected" : ""}>Đang soạn</option>
                <option value="pending_approval" ${state.quoteStatusFilter === "pending_approval" ? "selected" : ""}>Chờ duyệt</option>
                <option value="approved" ${state.quoteStatusFilter === "approved" ? "selected" : ""}>Đã duyệt</option>
                <option value="sent" ${state.quoteStatusFilter === "sent" ? "selected" : ""}>Đã gửi</option>
                <option value="rejected" ${state.quoteStatusFilter === "rejected" ? "selected" : ""}>Cần chỉnh sửa</option>
                <option value="cancelled" ${state.quoteStatusFilter === "cancelled" ? "selected" : ""}>Đã hủy</option>
                <option value="superseded" ${state.quoteStatusFilter === "superseded" ? "selected" : ""}>Đã thay thế</option>
              </select>
            `
                : ""
            }
            <button class="btn ${showingTrash ? "btn-navy" : ""}" onclick="App.toggleDeletedTrash()" title="Xem danh sách báo giá đã xóa mềm và khôi phục">
               ${showingTrash ? "← Danh sách chính" : `${iconSvg("trash")}Thùng rác (${deletedList.length})`}
            </button>
            <button class="btn btn-primary" onclick="App.showTab('flow1')">
              + Lập Báo Giá Mới
            </button>
          </div>
        </div>


        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:94px; min-width:86px;">Số Báo Giá</th>
                <th style="width:76px; min-width:72px;">Ngày BG</th>
                <th style="min-width:165px;">Khách Hàng & Dự Án</th>
                <th style="width:152px; min-width:142px;" title="Dòng 1: Người tạo hồ sơ · Dòng 2: Người đảm trách (PIC) · Dòng 3: Người duyệt">Nhân Sự</th>
                <th class="c" style="width:74px;">${showingTrash ? "Xóa Lúc" : "Cập Nhật"}</th>
                ${showCost ? '<th class="r cost-col" style="width:102px;">Tổng Giá Cost</th>' : ""}
                <th class="r" style="width:104px;">Tổng Trước Thuế</th>
                <th class="c" style="width:42px;">VAT</th>
                <th class="r" style="width:106px;">Tổng Sau Thuế</th>
                <th class="c" style="width:98px;">Trạng Thái</th>
                <th class="c" style="width:140px;">Thao Tác</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length > 0
                  ? filtered
                      .map((q) => {
                        const isBasic = isBasicQuote(q);
                        const isCancelled = q.status === "cancelled";
                        const isSuperseded = q.status === "superseded";
                        const canEditRow = canUserEditQuote(q);
                        const canWithdrawRow =
                          !showingTrash && canUserWithdrawQuote(q);
                        const canMarkSentRow = canUserMarkSent(q);
                        const canSendBasicRow = canUserSendBasicQuote(q);
                        const canCancelRow = canUserCancelQuote(q);
                        const canSoftDeleteRow =
                          !showingTrash &&
                          canDelete &&
                          !["approved", "sent", "cancelled"].includes(q.status);
                        const canRestoreRow =
                          showingTrash &&
                          (canDelete ||
                            canApprove ||
                            state.currentUser?.role === "admin" ||
                            q.deleted_by === state.currentUser?.username);
                        const expRow = getQuoteExportState(q);
                        const ppl = resolveQuotePeople(q);
                        const viewTooltip = isCancelled
                          ? `Báo giá Đã hủy bởi ${q.cancelled_by_name || q.cancelled_by || "—"} (Chỉ xem)`
                          : isSuperseded
                            ? "Báo giá Đã thay thế bởi bản mới hơn (Chỉ đọc)"
                            : q.status === "pending_approval"
                              ? "Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn"
                              : q.status === "approved" || q.status === "sent"
                                ? `Báo giá ${q.status === "sent" ? "Đã gửi" : "Đã duyệt"} (Khóa chỉnh sửa - Nhấn để xem chi tiết)`
                                : `Quyền thao tác thuộc về PIC hiện tại: ${ppl.picName}${ppl.picHandle ? ` (${ppl.picHandle})` : ""} (Chế độ Chỉ xem)`;

                        const displayApproverMain =
                          ppl.approverName && ppl.approverName !== "—"
                            ? ppl.approverName
                            : ppl.approvedBy || "—";

                        const dtStr = ppl.approvedAt
                          ? formatDateTimeVN(ppl.approvedAt)
                          : "";
                        const selfApprovedLabel =
                          q.approval_type === "self_approved"
                            ? " (Giám đốc tự duyệt)"
                            : "";
                        const approverTitle =
                          q.status === "approved" || q.status === "sent"
                            ? `Người duyệt: ${displayApproverMain}${ppl.isDiffActualApprover ? ` | Thực duyệt: ${ppl.approvedBy}` : ""}${selfApprovedLabel}${dtStr ? ` (${dtStr})` : ""}`
                            : `Người duyệt: ${displayApproverMain}`;

                        const isPicRow = isCurrentUserQuotePic(q);
                        const canTransferPicRow =
                          !showingTrash && canUserTransferPic(q);
                        const isDirectorEmergRow = isDirectorEmergencyEdit(q);
                        // Quyền theo PIC: Chỉ hiện nút Tự phê duyệt khi chính Giám đốc / Quản lý đang là PIC hiện tại
                        const canSelfApproveRow =
                          !showingTrash &&
                          !isBasic &&
                          canApprove &&
                          (q.status === "draft" || q.status === "rejected") &&
                          isPicRow &&
                          !isDirectorEmergRow;
                        const canApprovePendingRow =
                          !showingTrash &&
                          !isBasic &&
                          canApprove &&
                          q.status === "pending_approval";
                        // Mã 25 + PIC: Chỉ duyệt trực tiếp báo giá Cần chỉnh sửa khi Giám đốc ĐÃ nhận PIC
                        const canDirectorApproveRejectedRow =
                          !showingTrash &&
                          !isBasic &&
                          canApprove &&
                          q.status === "rejected" &&
                          isDirectorEmergRow;
                        const showDirectorBadgeRow = hasDirectorEditedBadge(q);

                        return `
                <tr style="${isCancelled ? "background:#fff5f5;" : isSuperseded ? "opacity:0.82;" : ""}">
                  <td style="white-space:nowrap;">
                    <strong style="color:var(--navy)">${esc(q.quote_number)}</strong>
                    <div style="font-size:11px;color:var(--muted)">Rev ${String(q.revision || 1).padStart(2, "0")}</div>
                    <div style="margin-top:2px;">${getQuoteTypeBadgeHtml(q, true)}</div>
                  </td>
                  <td style="white-space:nowrap;">${esc(formatDateDMY(q.quote_date))}</td>
                  <td>
                    <strong>${esc(q.customer_name)}</strong>
                    <div style="font-size:12px;color:var(--muted)">${esc(q.project_name || q.install_location || "—")}</div>
                  </td>
                  <td class="q-people-merged">
                    <div class="q-p-line" title="Người tạo hồ sơ: ${esc(ppl.creatorName)}${ppl.creatorHandle ? ` (${esc(ppl.creatorHandle)})` : ""}">
                      <span class="q-p-lbl creator">Tạo:</span>
                      <span class="q-p-val">${esc(ppl.creatorName)}</span>
                    </div>
                    <div class="q-p-line" title="担当者 Đảm trách (PIC): ${esc(ppl.picName)}${ppl.picPhone ? ` · ${esc(ppl.picPhone)}` : ""}">
                      <span class="q-p-lbl creator">PIC:</span>
                      <span class="q-p-val pic">${esc(ppl.picName)}</span>
                    </div>
                    ${
                      !isBasic
                        ? `
                      <div class="q-p-line" title="${esc(approverTitle)}">
                        <span class="q-p-lbl creator">Duyệt:</span>
                        <span class="q-p-val">${esc(ppl.approvedBy || displayApproverMain)}</span>
                        ${
                          q.status === "approved" || q.status === "sent"
                            ? `<span class="q-p-tick" title="${esc(approverTitle)}">${iconSvg("check", "width:12px;height:12px;")}</span>`
                            : ""
                        }
                      </div>
                    `
                        : `
                      <div class="q-p-line" title="Báo giá căn bản: không cần duyệt">
                        <span class="q-p-lbl creator">Loại:</span>
                        <span class="q-p-val" style="color:#0e7490;">Không cần duyệt</span>
                      </div>
                    `
                    }
                  </td>
                  <td class="c" style="font-size:11.5px;line-height:1.3;padding:6px 6px;">
                    ${(() => {
                      const tsVal = showingTrash
                        ? q.deleted_at || q.updated_at
                        : q.updated_at || q.created_at;
                      const raw = String(tsVal || "")
                        .trim()
                        .split(/[\sT]+/);
                      const d = formatDateDMY(raw[0] || "");
                      const t = (raw[1] || "").slice(0, 5);
                      return (
                        `<div style="font-weight:600;color:#334155;">${esc(d)}</div>` +
                        (t
                          ? `<div style="font-size:11px;color:var(--muted);">${esc(t)}</div>`
                          : "") +
                        (showingTrash && (q.deleted_by_name || q.deleted_by)
                          ? `<div style="font-size:10.5px;color:#b91c1c;">${esc(q.deleted_by_name || q.deleted_by)}</div>`
                          : "")
                      );
                    })()}
                  </td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(q.subtotal_cost)}</td>` : ""}
                  <td class="r"><strong>${fmtVnd(q.subtotal_before_tax)}</strong></td>
                  <td class="c">${q.vat_percent}%</td>
                  <td class="r" style="color:var(--green);font-weight:700;">${fmtVnd(q.total_after_tax)}</td>
                  <td class="c">
                    ${
                      showingTrash
                        ? `<span class="status-pill status-deleted">Đã xóa</span><div style="font-size:10.5px;color:var(--muted);margin-top:2px;">Trước xóa: ${esc(statusLabels[q.status] || q.status)}</div>`
                        : `<span class="status-pill status-${esc(q.status)}">${statusLabels[q.status] || q.status}</span>`
                    }
                    ${
                      !showingTrash && showDirectorBadgeRow
                        ? `
                      <div style="margin-top:3px;"><span class="director-edited-badge" style="font-size:9.5px;padding:1px 5px;">GĐ sửa &amp; duyệt</span></div>
                    `
                        : ""
                    }
                    ${
                      !showingTrash &&
                      q.status === "sent" &&
                      (q.sent_method || q.sent_date)
                        ? `
                      <div style="font-size:10.5px;color:#1d4ed8;margin-top:3px;line-height:1.25;">
                        ${esc(q.sent_method || "")}${q.sent_date ? ` · ${esc(formatDateDMY(q.sent_date))}` : ""}
                      </div>
                    `
                        : ""
                    }
                    ${
                      !showingTrash && isCancelled
                        ? `
                      <div style="font-size:10.5px;color:#b91c1c;margin-top:3px;line-height:1.25;" title="Hủy bởi ${esc(q.cancelled_by_name || q.cancelled_by || "—")} lúc ${esc(formatDateTimeVN(q.cancelled_at))} · Lý do: ${esc(q.cancelled_reason || "")}">
                        Hủy: ${esc(q.cancelled_by_name || q.cancelled_by || "—")}<br>
                        <span style="color:#7f1d1d;">${esc((q.cancelled_reason || "").slice(0, 42))}${(q.cancelled_reason || "").length > 42 ? "…" : ""}</span>
                      </div>
                    `
                        : ""
                    }
                  </td>
                  <td class="c">
                    <div class="action-group-compact">
                      ${
                        showingTrash
                          ? `
                        <button class="btn btn-icon" onclick="App.openQuoteToTab(${q.id}, 'flow2')" title="Xem nội dung (chỉ đọc)">${iconSvg("eye")}</button>
                        <button class="btn btn-icon" onclick="App.openQuoteHistoryModal(${q.id})" title="Xem lịch sử xóa & chỉnh sửa">${iconSvg("clock")}</button>
                        ${
                          canRestoreRow
                            ? `
                          <button class="btn btn-sm btn-primary" style="padding:4px 8px;font-size:11.5px;" onclick="App.restoreQuote(${q.id})" title="Khôi phục báo giá về danh sách chính">↺</button>
                        `
                            : ""
                        }
                      `
                          : `
                        ${
                          canEditRow
                            ? `
                          <button class="btn btn-icon btn-navy" onclick="App.openQuoteToTab(${q.id}, 'flow2')" title="Chỉnh sửa báo giá">
                            ${iconSvg("edit")}
                          </button>
                        `
                            : `
                          <button class="btn btn-icon" onclick="App.openQuoteToTab(${q.id}, 'flow2')" title="${esc(viewTooltip)}">
                            ${iconSvg("eye")}
                          </button>
                        `
                        }
                        ${
                          !isCancelled
                            ? `
                          <button class="btn btn-icon ${!expRow.allowed ? "btn-export-locked" : ""}" onclick="App.openQuoteToTab(${q.id}, 'print')" title="${expRow.allowed ? "Xem bản in / Xuất PDF" : esc(expRow.reason)}">${iconSvg("printer")}</button>
                        `
                            : ""
                        }
                        ${
                          q.status !== "pending_approval"
                            ? `
                          <button class="btn btn-icon" onclick="App.createNewRevision(${q.id})" title="Tạo bản mới (+Rev)">${iconSvg("copy")}</button>
                        `
                            : ""
                        }
                        <button class="btn btn-icon" onclick="App.openQuoteHistoryModal(${q.id})" title="Xem lịch sử chỉnh sửa, phê duyệt, xóa/hủy">${iconSvg("clock")}</button>
                        ${
                          canTransferPicRow
                            ? `
                          <button class="btn btn-sm" style="background:#e0f2fe;border-color:#7dd3fc;color:#0369a1;padding:3px 7px;font-size:11px;font-weight:700;" onclick="App.openTransferPicModal(${q.id})" title="Chuyển quyền phụ trách (PIC) sang Sales khác hoặc Giám đốc (ghi lịch sử người chuyển, người nhận và thời điểm)">⇄ PIC</button>
                        `
                            : ""
                        }
                        ${
                          canWithdrawRow
                            ? `
                          <button class="btn btn-sm" style="background:#fef3c7;border-color:#f59e0b;color:#b45309;padding:3px 7px;font-size:11px;" onclick="App.withdrawQuoteFromApproval(${q.id})" title="Rút báo giá từ Chờ duyệt về Đang soạn để chỉnh sửa (ghi lịch sử & thông báo Giám đốc)">↺ Rút về Đang soạn</button>
                        `
                            : ""
                        }
                        ${
                          !isBasic &&
                          !canApprove &&
                          canEditRow &&
                          (q.status === "draft" || q.status === "rejected")
                            ? `
                          <button class="btn btn-icon" style="background:#fef3c7;border-color:#f59e0b;color:#b45309;" onclick="App.changeQuoteStatus(${q.id}, 'pending_approval')" title="Gửi duyệt báo giá cho Giám đốc">${iconSvg("send")}</button>
                        `
                            : ""
                        }
                        ${
                          canApprovePendingRow ||
                          canSelfApproveRow ||
                          canDirectorApproveRejectedRow
                            ? `
                          <button class="btn btn-icon btn-primary" onclick="App.changeQuoteStatus(${q.id}, 'approved')" title="${canDirectorApproveRejectedRow ? "Giám đốc chỉnh sửa và duyệt báo giá Cần chỉnh sửa" : canSelfApproveRow ? "Tự phê duyệt báo giá chính thức (Giám đốc tự duyệt)" : "Phê duyệt báo giá"}">${iconSvg("check")}</button>
                        `
                            : ""
                        }
                        ${
                          canApprovePendingRow
                            ? `
                          <button class="btn btn-icon btn-danger" onclick="App.changeQuoteStatus(${q.id}, 'rejected')" title="Yêu cầu Sales chỉnh sửa lại">${iconSvg("x")}</button>
                        `
                            : ""
                        }
                        ${
                          canSendBasicRow
                            ? `
                          <button class="btn btn-sm" style="background:#0891b2;border-color:#0e7490;color:#fff;padding:3px 7px;font-size:11px;" onclick="App.sendBasicQuoteById(${q.id})" title="Xuất PDF Báo giá căn bản (mộc nhỏ, chữ ký người lập, không watermark), ghi nhận Đã gửi và thông báo Giám đốc">${iconSvg("send")} Gửi báo giá</button>
                        `
                            : ""
                        }
                        ${
                          canMarkSentRow
                            ? `
                          <button class="btn btn-icon" style="background:#dbeafe;border-color:#60a5fa;color:#1d4ed8;" onclick="App.openMarkSentModal(${q.id})" title="Đánh dấu Đã gửi KH (ghi ngày gửi & cách gửi: Email / Zalo / Giấy)">${iconSvg("mail")}</button>
                        `
                            : ""
                        }
                        ${
                          canCancelRow
                            ? `
                          <button class="btn btn-sm btn-danger" style="padding:3px 7px;font-size:11px;" onclick="App.openCancelQuoteModal(${q.id})" title="Hủy báo giá đã duyệt/đã gửi (bắt buộc nhập lý do)">Hủy</button>
                        `
                            : ""
                        }
                        ${
                          canSoftDeleteRow
                            ? `
                          <button class="btn btn-icon btn-danger" onclick="App.deleteQuote(${q.id})" title="Xóa mềm báo giá (chuyển vào Thùng rác, khôi phục được)">${iconSvg("trash")}</button>
                        `
                            : ""
                        }
                      `
                      }
                    </div>
                  </td>
                </tr>
              `;
                      })
                      .join("")
                  : `
                <tr>
                  <td colspan="${showCost ? 11 : 10}" class="c" style="padding:18px;color:var(--muted);">
                    ${showingTrash ? "Thùng rác đang trống (chưa có báo giá nào bị xóa mềm)." : "Không tìm thấy hồ sơ báo giá nào phù hợp với bộ lọc hiện tại."}
                  </td>
                </tr>
              `
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function toggleDeletedTrash() {
    state.showDeletedTrash = !state.showDeletedTrash;
    renderQuotesList();
  }

  function setQuoteFilter(type, val) {
    if (type === "search") state.quoteSearch = val;
    if (type === "status") state.quoteStatusFilter = val;
    const activeEl = document.activeElement;
    const wasSearchFocused = activeEl && activeEl.id === "quoteSearchInput";
    const selStart = wasSearchFocused ? activeEl.selectionStart : null;
    const selEnd = wasSearchFocused ? activeEl.selectionEnd : null;

    renderQuotesList();

    if (wasSearchFocused) {
      const nextInput = document.getElementById("quoteSearchInput");
      if (nextInput) {
        nextInput.focus();
        try {
          if (selStart !== null && selEnd !== null) {
            nextInput.setSelectionRange(selStart, selEnd);
          }
        } catch {}
      }
    }
  }

  async function openQuoteToTab(id, tab) {
    await loadQuotationById(id);
    showTab(tab);
  }

  function deleteQuote(id) {
    const target = state.quotations.find((q) => q.id === id);
    if (target && (target.status === "approved" || target.status === "sent")) {
      toast(
        "Báo giá đã duyệt hoặc đã gửi KH không thể xóa. Vui lòng dùng nút Hủy (kèm lý do).",
      );
      openCancelQuoteModal(id);
      return;
    }
    const qNum = target ? target.quote_number : `#${id}`;
    const cName = target ? target.customer_name : "";
    const ppl = resolveQuotePeople(target);

    openConfirmModal({
      title: `${iconSvg("alert")} Xác Nhận Xóa Mềm Hồ Sơ Báo Giá`,
      okText: `${iconSvg("trash")} Xác nhận Xóa mềm`,
      isDanger: true,
      messageHtml: `
        Bạn có chắc chắn muốn <strong style="color:var(--red)">XÓA MỀM</strong> hồ sơ báo giá này (chuyển vào Thùng rác)?
        <div style="background:#fff5f5;border:1px solid #fecaca;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:13px;line-height:1.5;">
          <div>• Số báo giá: <strong style="color:var(--red)">${esc(qNum)}</strong></div>
          <div>• Khách hàng: <strong>${esc(cName)}</strong></div>
          <div>• Người tạo: <strong>${esc(ppl.creatorName)}</strong>${ppl.creatorHandle && !ppl.creatorName.startsWith("@") ? ` (${esc(ppl.creatorHandle)})` : ""}</div>
          <div>• Người đảm trách (PIC): <strong>${esc(ppl.picName)}</strong></div>
          <div>• Trạng thái hiện tại: <strong>${esc(QUOTE_STATUS_LABELS[target?.status] || target?.status || "—")}</strong></div>
        </div>
        <span style="color:#475569;font-size:12.5px;">Bản ghi vẫn được giữ nguyên trong cơ sở dữ liệu, ghi nhật ký lịch sử (người xóa & thời điểm), thông báo cho nhân viên phụ trách và <strong>có thể khôi phục trong Thùng rác</strong>.</span>
      `,
      onConfirm: async () => {
        try {
          const delRes = await api(`/api/quotations/${id}`, {
            method: "DELETE",
          });
          await loadBootstrap();
          state.lastQuotesFingerprint = computeQuotesFingerprint(
            state.quotations,
          );
          renderAll();
          if (delRes && delRes.soft_deleted) {
            toast(
              `Đã xóa mềm báo giá ${qNum} (có thể khôi phục trong Thùng rác).`,
            );
          } else {
            toast(
              `Cảnh báo: Server đang chạy bản cũ chưa bật xóa mềm! Vui lòng restart Node server.`,
            );
          }
        } catch (err) {
          toast("Lỗi xóa: " + err.message);
        }
      },
    });
  }

  // ===========================================================================
  // TAB 5: QUẢN LÝ SẢN PHẨM, THIẾT BỊ & DỊCH VỤ (MASTER DATA & EXCEL)
  // ===========================================================================
  function getFilteredAndSortedModels() {
    const search = (state.catModelSearch || "").trim().toLowerCase();
    const list = state.models.filter((m) => {
      if (
        state.catFilterProd !== "ALL" &&
        m.product_line !== state.catFilterProd
      )
        return false;
      if (search) {
        const hay = [
          m.product_line,
          m.model_code,
          `model ${m.model_code}`,
          String(m.flow_rate),
          m.fan_model,
          `${m.motor_kw}kw`,
          `${m.fan_pressure_pa}pa`,
          m.pump_model,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const sortKey = state.catModelSort || "default";
    if (sortKey === "default") return list;

    const sorted = [...list];
    const numCode = (c) => {
      const n = parseFloat(String(c || "").replace(/[^0-9.]/g, ""));
      return Number.isNaN(n) ? 0 : n;
    };

    sorted.sort((a, b) => {
      switch (sortKey) {
        case "prod_asc":
          return String(a.product_line || "").localeCompare(
            String(b.product_line || ""),
          );
        case "prod_desc":
          return String(b.product_line || "").localeCompare(
            String(a.product_line || ""),
          );
        case "model_asc":
          return (
            numCode(a.model_code) - numCode(b.model_code) ||
            String(a.model_code).localeCompare(String(b.model_code))
          );
        case "model_desc":
          return (
            numCode(b.model_code) - numCode(a.model_code) ||
            String(b.model_code).localeCompare(String(a.model_code))
          );
        case "flow_asc":
          return Number(a.flow_rate || 0) - Number(b.flow_rate || 0);
        case "flow_desc":
          return Number(b.flow_rate || 0) - Number(a.flow_rate || 0);
        case "tower_base_asc":
          return Number(a.tower_base || 0) - Number(b.tower_base || 0);
        case "tower_base_desc":
          return Number(b.tower_base || 0) - Number(a.tower_base || 0);
        case "fan_base_asc":
          return Number(a.fan_base || 0) - Number(b.fan_base || 0);
        case "fan_base_desc":
          return Number(b.fan_base || 0) - Number(a.fan_base || 0);
        case "pump_base_asc":
          return Number(a.pump_base || 0) - Number(b.pump_base || 0);
        case "pump_base_desc":
          return Number(b.pump_base || 0) - Number(a.pump_base || 0);
        case "total_cost_asc":
          return Number(a.total_cost || 0) - Number(b.total_cost || 0);
        case "total_cost_desc":
          return Number(b.total_cost || 0) - Number(a.total_cost || 0);
        case "total_base_asc":
          return Number(a.total_base || 0) - Number(b.total_base || 0);
        case "total_base_desc":
          return Number(b.total_base || 0) - Number(a.total_base || 0);
        default:
          return 0;
      }
    });
    return sorted;
  }

  function getFilteredAndSortedEquip() {
    const search = (state.equipSearch || "").trim().toLowerCase();
    const list = state.equipment.filter((e) => {
      if (state.equipFilterCat !== "ALL" && e.category !== state.equipFilterCat)
        return false;
      if (search) {
        const hay = [
          e.category,
          e.name_jp,
          e.name_vi,
          e.specs,
          e.unit,
          e.origin_note,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const sortKey = state.equipSort || "default";
    if (sortKey === "default") return list;

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "cat_asc":
          return String(a.category || "").localeCompare(
            String(b.category || ""),
          );
        case "cat_desc":
          return String(b.category || "").localeCompare(
            String(a.category || ""),
          );
        case "jp_asc":
          return String(a.name_jp || "").localeCompare(String(b.name_jp || ""));
        case "jp_desc":
          return String(b.name_jp || "").localeCompare(String(a.name_jp || ""));
        case "name_asc":
          return String(a.name_vi || "").localeCompare(
            String(b.name_vi || ""),
            "vi",
          );
        case "name_desc":
          return String(b.name_vi || "").localeCompare(
            String(a.name_vi || ""),
            "vi",
          );
        case "cost_asc":
          return Number(a.cost_price || 0) - Number(b.cost_price || 0);
        case "cost_desc":
          return Number(b.cost_price || 0) - Number(a.cost_price || 0);
        case "base_asc":
          return Number(a.base_price ?? -1) - Number(b.base_price ?? -1);
        case "base_desc":
          return Number(b.base_price ?? -1) - Number(a.base_price ?? -1);
        default:
          return 0;
      }
    });
    return sorted;
  }

  function sortIconHtml(currentSort, prefix) {
    if (currentSort === `${prefix}_asc`)
      return ' <span style="color:var(--green)">↑</span>';
    if (currentSort === `${prefix}_desc`)
      return ' <span style="color:var(--red)">↓</span>';
    return ' <span style="opacity:0.35;font-size:11px;">⇅</span>';
  }

  function renderCatalogView() {
    const container = document.getElementById("view-catalog");
    if (!container) return;

    const showCost = state.permissions.canViewCost;
    const canManageCat = state.permissions.canManageCatalog;
    const canExport = state.permissions.canExportExcel || canManageCat;
    const productLines = [...new Set(state.models.map((m) => m.product_line))];
    const filteredModels = getFilteredAndSortedModels();
    const filteredEquip = getFilteredAndSortedEquip();
    const mSort = state.catModelSort || "default";
    const eSort = state.equipSort || "default";

    const activeEl = document.activeElement;
    const focusId =
      activeEl &&
      (activeEl.id === "catModelSearchInput" ||
        activeEl.id === "equipSearchInput")
        ? activeEl.id
        : null;
    const selStart = focusId ? activeEl.selectionStart : null;
    const selEnd = focusId ? activeEl.selectionEnd : null;

    container.innerHTML = `
      <div class="card">
        <div class="row-between">
          <div>
            <h2 class="card-title">Quản Lý Sản Phẩm, Thiết Bị & Dịch Vụ</h2>
            <p style="margin:4px 0 0;font-size:12.5px;color:var(--muted)">
              ${state.models.length} cấu hình Sản phẩm Hệ tháp (Giá Cost & Giá Cơ Bản) và ${state.equipment.length} thiết bị đo, quạt, bơm, phụ kiện, dịch vụ.
            </p>
          </div>
          <div class="row">
            ${
              canExport
                ? `
              <a class="btn btn-navy" href="/api/catalog/export-excel?token=${encodeURIComponent(state.authToken)}" download="Data_bao_gia_Kyowa_Kako.xlsx" style="text-decoration:none">
                ${iconSvg("download")} Xuất Danh Mục Ra Excel (.xlsx 3 Sheet)
              </a>
            `
                : ""
            }
            ${
              canManageCat
                ? `
              <label class="btn btn-primary" style="cursor:pointer;margin:0;">
                ${iconSvg("upload")} Nhập / Cập Nhật Từ File Excel (.xlsx)
                <input type="file" accept=".xlsx" style="display:none" onchange="App.uploadExcelCatalog(this)">
              </label>
              <button class="btn" onclick="App.resyncDefaultExcel()">
                ${iconSvg("refresh")} Đồng bộ lại từ file Data báo giá.xlsx gốc
              </button>
            `
                : `
              <span class="status-pill status-pending_approval">Tài khoản của bạn ở chế độ Chỉ xem Danh mục</span>
            `
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="row" style="align-items:center; flex:1;">
            <h3 class="card-title" style="margin:0;">1. Bảng Giá Cấu Hình Hệ Tháp (${filteredModels.length}/${state.models.length} Model)</h3>
            <select onchange="App.setCatFilterProd(this.value)">
              <option value="ALL" ${state.catFilterProd === "ALL" ? "selected" : ""}>Tất cả dòng tháp (${state.models.length})</option>
              ${productLines.map((p) => `<option value="${esc(p)}" ${state.catFilterProd === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
            <input type="text" id="catModelSearchInput"
                   placeholder="Tìm dòng SP, mã model, lưu lượng, quạt, bơm..."
                   value="${esc(state.catModelSearch || "")}"
                   oninput="App.setCatModelSearch(this.value)"
                   style="flex:1 1 210px;">
            <select onchange="App.setCatModelSort(this.value)" title="Sắp xếp bảng cấu hình Hệ tháp">
              <option value="default" ${mSort === "default" ? "selected" : ""}>⇅ Sắp xếp: Mặc định</option>
              <option value="flow_asc" ${mSort === "flow_asc" ? "selected" : ""}>Lưu lượng: Thấp → Cao (↑)</option>
              <option value="flow_desc" ${mSort === "flow_desc" ? "selected" : ""}>Lưu lượng: Cao → Thấp (↓)</option>
              <option value="total_base_asc" ${mSort === "total_base_asc" ? "selected" : ""}>Tổng Giá Cơ Bản: Thấp → Cao (↑)</option>
              <option value="total_base_desc" ${mSort === "total_base_desc" ? "selected" : ""}>Tổng Giá Cơ Bản: Cao → Thấp (↓)</option>
              <option value="tower_base_asc" ${mSort === "tower_base_asc" ? "selected" : ""}>Giá Tháp (CB): Thấp → Cao (↑)</option>
              <option value="tower_base_desc" ${mSort === "tower_base_desc" ? "selected" : ""}>Giá Tháp (CB): Cao → Thấp (↓)</option>
              ${
                showCost
                  ? `
                <option value="total_cost_asc" ${mSort === "total_cost_asc" ? "selected" : ""}>Tổng Giá Cost: Thấp → Cao (↑)</option>
                <option value="total_cost_desc" ${mSort === "total_cost_desc" ? "selected" : ""}>Tổng Giá Cost: Cao → Thấp (↓)</option>
              `
                  : ""
              }
              <option value="model_asc" ${mSort === "model_asc" ? "selected" : ""}>Mã Model: Nhỏ → Lớn (↑)</option>
              <option value="model_desc" ${mSort === "model_desc" ? "selected" : ""}>Mã Model: Lớn → Nhỏ (↓)</option>
              <option value="prod_asc" ${mSort === "prod_asc" ? "selected" : ""}>Dòng SP: A → Z (↑)</option>
              <option value="prod_desc" ${mSort === "prod_desc" ? "selected" : ""}>Dòng SP: Z → A (↓)</option>
            </select>
            ${
              state.catModelSearch ||
              state.catFilterProd !== "ALL" ||
              mSort !== "default"
                ? `
              <button class="btn btn-sm" onclick="App.resetCatModelFilter()" title="Xóa bộ lọc và sắp xếp">${iconSvg("x")} Đặt lại</button>
            `
                : ""
            }
          </div>
          ${
            canManageCat
              ? `
            <button class="btn btn-sm btn-primary" onclick="App.showAddModelModal()">
              + Thêm Model Tháp Mới
            </button>
          `
              : ""
          }
        </div>

        <div id="addModelFormWrap" class="hidden" style="background:#f8fafc;padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <strong style="color:var(--navy);display:block;margin-bottom:8px;">Thêm / Cập nhật Model Tháp</strong>
          <div class="grid-4" style="margin-bottom:10px;">
            <label class="field">Dòng tháp <input type="text" id="nm_prod" value="FSW 1.0L"></label>
            <label class="field">Mã Model <input type="text" id="nm_code" placeholder="VD: 80"></label>
            <label class="field">Lưu lượng (m³/min) <input type="number" id="nm_flow" value="60"></label>
            <label class="field">Dòng Quạt / Motor kW / Pa <input type="text" id="nm_fan" value="#2 | 3.7 | 1100"></label>
            <label class="field">Giá Cost Hệ tháp <input type="number" id="nm_tc" value="110930000"></label>
            <label class="field">Giá Cơ Bản Hệ tháp <input type="number" id="nm_tb" value="221860000"></label>
            <label class="field">Giá Cost Quạt <input type="number" id="nm_fc" value="69793000"></label>
            <label class="field">Giá Cơ Bản Quạt <input type="number" id="nm_fb" value="139586000"></label>
            <label class="field">Dòng Bơm <input type="text" id="nm_pump" value="40VO3 0.75kW"></label>
            <label class="field">Giá Cost Bơm <input type="number" id="nm_pc" value="91328000"></label>
            <label class="field">Giá Cơ Bản Bơm <input type="number" id="nm_pb" value="182656000"></label>
            <label class="field">Giá Cơ Bản Tủ Điện <input type="number" id="nm_pnb" value="189220000"></label>
          </div>
          <div class="row">
            <button class="btn btn-sm btn-primary" onclick="App.submitNewModel()">Lưu Model</button>
            <button class="btn btn-sm" onclick="document.getElementById('addModelFormWrap').classList.add('hidden')">Đóng</button>
          </div>
        </div>

        <div class="table-wrap" style="max-height: 460px; overflow-y: auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('prod')" title="Nhấn để sắp xếp theo Dòng SP">Dòng SP${sortIconHtml(mSort, "prod")}</th>
                <th style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('model')" title="Nhấn để sắp xếp theo Mã Model">Model${sortIconHtml(mSort, "model")}</th>
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('flow')" title="Nhấn để sắp xếp theo Lưu lượng">Lưu lượng${sortIconHtml(mSort, "flow")}</th>
                ${showCost ? '<th class="r cost-col">Tháp (Cost)</th>' : ""}
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('tower_base')" title="Nhấn để sắp xếp theo Giá Tháp">Tháp (Cơ bản)${sortIconHtml(mSort, "tower_base")}</th>
                <th>Quạt (Motor/Pa)</th>
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('fan_base')" title="Nhấn để sắp xếp theo Giá Quạt">Giá Quạt (CB)${sortIconHtml(mSort, "fan_base")}</th>
                <th>Dòng Bơm</th>
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('pump_base')" title="Nhấn để sắp xếp theo Giá Bơm">Giá Bơm (CB)${sortIconHtml(mSort, "pump_base")}</th>
                <th class="r">Tủ điện (CB)</th>
                <th class="r">Stage (CB)</th>
                <th class="r">QL & TK (CB)</th>
                ${showCost ? `<th class="r cost-col" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('total_cost')" title="Nhấn để sắp xếp theo Tổng Cost">Tổng Cost${sortIconHtml(mSort, "total_cost")}</th>` : ""}
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleCatModelColSort('total_base')" title="Nhấn để sắp xếp theo Tổng Giá Cơ Bản">Tổng Giá Cơ Bản${sortIconHtml(mSort, "total_base")}</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredModels.length > 0
                  ? filteredModels
                      .map(
                        (m) => `
                <tr>
                  <td><strong>${esc(m.product_line)}</strong></td>
                  <td><strong>${esc(m.model_code)}</strong></td>
                  <td class="r">${m.flow_rate}</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(m.tower_cost)}</td>` : ""}
                  <td class="r">${fmtVnd(m.tower_base)}</td>
                  <td>${esc(m.fan_model)} (${m.motor_kw}kW, ${m.fan_pressure_pa}Pa)</td>
                  <td class="r">${fmtVnd(m.fan_base)}</td>
                  <td>${esc(m.pump_model)}</td>
                  <td class="r">${fmtVnd(m.pump_base)}</td>
                  <td class="r">${fmtVnd(m.panel_base)}</td>
                  <td class="r">${fmtVnd(m.stage_base)}</td>
                  <td class="r">${fmtVnd(m.mgmt_base)}</td>
                  ${showCost ? `<td class="r cost-col"><strong>${fmtVnd(m.total_cost)}</strong></td>` : ""}
                  <td class="r"><strong style="color:var(--green)">${fmtVnd(m.total_base)}</strong></td>
                </tr>
              `,
                      )
                      .join("")
                  : `
                <tr>
                  <td colspan="${showCost ? 14 : 12}" class="c" style="padding:18px;color:var(--muted);">
                    Không tìm thấy Model tháp nào phù hợp với từ khóa "${esc(state.catModelSearch)}".
                  </td>
                </tr>
              `
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="row" style="align-items:center; flex:1;">
            <h3 class="card-title" style="margin:0;">2. Danh Mục khác (${filteredEquip.length}/${state.equipment.length})</h3>
            <select onchange="App.setEquipFilterCat(this.value)">
              <option value="ALL" ${state.equipFilterCat === "ALL" ? "selected" : ""}>Tất cả nhóm (${state.equipment.length})</option>
              <option value="instrument" ${state.equipFilterCat === "instrument" ? "selected" : ""}>Thiết bị đo (Sheet 3 Excel)</option>
              <option value="option" ${state.equipFilterCat === "option" ? "selected" : ""}>Option Hệ tháp (pH, Bồn hóa chất, INV...)</option>
              <option value="fan" ${state.equipFilterCat === "fan" ? "selected" : ""}>Quạt hút lẻ (Exhaust Fan)</option>
              <option value="pump" ${state.equipFilterCat === "pump" ? "selected" : ""}>Bơm tuần hoàn lẻ (Pump)</option>
              <option value="service" ${state.equipFilterCat === "service" ? "selected" : ""}>Dịch vụ (Thiết kế, Vận chuyển, Lắp đặt...)</option>
            </select>
            <input type="text" id="equipSearchInput"
                   placeholder="Tìm tên thiết bị/dịch vụ, tiếng Nhật, thông số, xuất xứ..."
                   value="${esc(state.equipSearch || "")}"
                   oninput="App.setEquipSearch(this.value)"
                   style="flex:1 1 210px;">
            <select onchange="App.setEquipSort(this.value)" title="Sắp xếp bảng Thiết bị & Dịch vụ">
              <option value="default" ${eSort === "default" ? "selected" : ""}>⇅ Sắp xếp: Mặc định</option>
              <option value="base_asc" ${eSort === "base_asc" ? "selected" : ""}>Đơn giá cơ bản: Thấp → Cao (↑)</option>
              <option value="base_desc" ${eSort === "base_desc" ? "selected" : ""}>Đơn giá cơ bản: Cao → Thấp (↓)</option>
              ${
                showCost
                  ? `
                <option value="cost_asc" ${eSort === "cost_asc" ? "selected" : ""}>Giá Cost: Thấp → Cao (↑)</option>
                <option value="cost_desc" ${eSort === "cost_desc" ? "selected" : ""}>Giá Cost: Cao → Thấp (↓)</option>
              `
                  : ""
              }
              <option value="name_asc" ${eSort === "name_asc" ? "selected" : ""}>Tên Thiết Bị / Dịch Vụ: A → Z (↑)</option>
              <option value="name_desc" ${eSort === "name_desc" ? "selected" : ""}>Tên Thiết Bị / Dịch Vụ: Z → A (↓)</option>
              <option value="cat_asc" ${eSort === "cat_asc" ? "selected" : ""}>Nhóm: A → Z (↑)</option>
              <option value="cat_desc" ${eSort === "cat_desc" ? "selected" : ""}>Nhóm: Z → A (↓)</option>
            </select>
            ${
              state.equipSearch ||
              state.equipFilterCat !== "ALL" ||
              eSort !== "default"
                ? `
              <button class="btn btn-sm" onclick="App.resetEquipFilter()" title="Xóa bộ lọc và sắp xếp">${iconSvg("x")} Đặt lại</button>
            `
                : ""
            }
          </div>
          ${
            canManageCat
              ? `
            <button class="btn btn-sm btn-primary" onclick="document.getElementById('addEquipFormWrap').classList.toggle('hidden')">
              + Thêm Thiết Bị / Dịch Vụ Mới
            </button>
          `
              : ""
          }
        </div>

        <div id="addEquipFormWrap" class="hidden" style="background:#f8fafc;padding:12px;border-radius:8px;border:1px solid var(--border);margin-bottom:14px;">
          <div class="grid-4" style="margin-bottom:10px;">
            <label class="field">Phân nhóm
              <select id="ne_cat">
                <option value="instrument">Thiết bị đo</option>
                <option value="option">Option Hệ tháp</option>
                <option value="fan">Quạt hút lẻ</option>
                <option value="pump">Bơm tuần hoàn lẻ</option>
                <option value="service">Dịch vụ</option>
              </select>
            </label>
            <label class="field">Tên tiếng Nhật <input type="text" id="ne_jp" placeholder="VD: 差圧計 / 排気ファン"></label>
            <label class="field">Tên tiếng Việt <input type="text" id="ne_vi" placeholder="Tên thiết bị / dịch vụ"></label>
            <label class="field">Thông số kỹ thuật <input type="text" id="ne_specs" placeholder="VD: 385 L/min x 10m x 2.2kW"></label>
            <label class="field">Đơn vị <input type="text" id="ne_unit" value="Pc/Cái"></label>
            <label class="field">Giá Cost (VND) <input type="number" id="ne_cost" value="0"></label>
            <label class="field">Giá Cơ Bản (VND) <input type="number" id="ne_base" value="0"></label>
            <label class="field">Xuất xứ / Ghi chú <input type="text" id="ne_note" value="KYOWA VN"></label>
          </div>
          <div class="row">
            <button class="btn btn-sm btn-primary" onclick="App.submitNewEquip()">Lưu Thiết Bị</button>
            <button class="btn btn-sm" onclick="document.getElementById('addEquipFormWrap').classList.add('hidden')">Đóng</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="cursor:pointer;user-select:none;" onclick="App.toggleEquipColSort('cat')" title="Nhấn để sắp xếp theo Nhóm">Nhóm${sortIconHtml(eSort, "cat")}</th>
                <th style="min-width:110px;cursor:pointer;user-select:none;" onclick="App.toggleEquipColSort('jp')" title="Nhấn để sắp xếp theo Tên tiếng Nhật">Tên tiếng Nhật${sortIconHtml(eSort, "jp")}</th>
                <th style="min-width:210px;cursor:pointer;user-select:none;" onclick="App.toggleEquipColSort('name')" title="Nhấn để sắp xếp theo Tên Thiết Bị / Dịch Vụ">Tên Thiết Bị / Dịch Vụ (Tiếng Việt)${sortIconHtml(eSort, "name")}</th>
                <th style="min-width:170px;">Thông số kỹ thuật</th>
                <th class="c">Đơn vị</th>
                ${showCost ? `<th class="r cost-col" style="cursor:pointer;user-select:none;" onclick="App.toggleEquipColSort('cost')" title="Nhấn để sắp xếp theo Giá Cost">Giá Cost (VND)${sortIconHtml(eSort, "cost")}</th>` : ""}
                <th class="r" style="cursor:pointer;user-select:none;" onclick="App.toggleEquipColSort('base')" title="Nhấn để sắp xếp theo Đơn giá cơ bản">Đơn giá cơ bản (VND)${sortIconHtml(eSort, "base")}</th>
                <th style="min-width:135px;">Quy tắc gói cơ bản</th>
                <th style="min-width:95px;">Ghi chú</th>
                ${canManageCat ? '<th class="c">Xóa</th>' : ""}
              </tr>
            </thead>
            <tbody>
              ${
                filteredEquip.length > 0
                  ? filteredEquip
                      .map(
                        (eq) => `
                <tr>
                  <td><strong>${esc(eq.category.toUpperCase())}</strong></td>
                  <td>${esc(eq.name_jp || "—")}</td>
                  <td><strong>${esc(eq.name_vi)}</strong></td>
                  <td>${esc(eq.specs || "—")}</td>
                  <td class="c">${esc(eq.unit)}</td>
                  ${showCost ? `<td class="r cost-col">${fmtVnd(eq.cost_price)}</td>` : ""}
                  <td class="r"><strong>${eq.base_price !== null ? fmtVnd(eq.base_price) : "Chưa có giá"}</strong></td>
                  <td>
                    ${
                      eq.is_default_included
                        ? `<span class="tag-included">Đã gồm mặc định x${eq.default_qty}</span>`
                        : `<span class="tag-optional">Cộng thêm theo dự án</span>`
                    }
                  </td>
                  <td>${esc(eq.origin_note || "")}</td>
                  ${
                    canManageCat
                      ? `
                    <td class="c">
                      <button class="btn btn-sm btn-danger" onclick="App.deleteEquip(${eq.id})" title="Xóa thiết bị">${iconSvg("trash")}</button>
                    </td>
                  `
                      : ""
                  }
                </tr>
              `,
                      )
                      .join("")
                  : `
                <tr>
                  <td colspan="${(showCost ? 9 : 8) + (canManageCat ? 1 : 0)}" class="c" style="padding:18px;color:var(--muted);">
                    Không tìm thấy Thiết bị / Dịch vụ nào phù hợp với từ khóa "${esc(state.equipSearch)}".
                  </td>
                </tr>
              `
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (focusId) {
      const nextInput = document.getElementById(focusId);
      if (nextInput) {
        nextInput.focus();
        try {
          if (selStart !== null && selEnd !== null) {
            nextInput.setSelectionRange(selStart, selEnd);
          }
        } catch {}
      }
    }
  }

  function setCatFilterProd(val) {
    state.catFilterProd = val;
    renderCatalogView();
  }

  function setCatModelSearch(val) {
    state.catModelSearch = val;
    renderCatalogView();
  }

  function setCatModelSort(val) {
    state.catModelSort = val;
    renderCatalogView();
  }

  function toggleCatModelColSort(prefix) {
    if (state.catModelSort === `${prefix}_asc`) {
      state.catModelSort = `${prefix}_desc`;
    } else {
      state.catModelSort = `${prefix}_asc`;
    }
    renderCatalogView();
  }

  function resetCatModelFilter() {
    state.catFilterProd = "ALL";
    state.catModelSearch = "";
    state.catModelSort = "default";
    renderCatalogView();
  }

  function setEquipFilterCat(val) {
    state.equipFilterCat = val;
    renderCatalogView();
  }

  function setEquipSearch(val) {
    state.equipSearch = val;
    renderCatalogView();
  }

  function setEquipSort(val) {
    state.equipSort = val;
    renderCatalogView();
  }

  function toggleEquipColSort(prefix) {
    if (state.equipSort === `${prefix}_asc`) {
      state.equipSort = `${prefix}_desc`;
    } else {
      state.equipSort = `${prefix}_asc`;
    }
    renderCatalogView();
  }

  function resetEquipFilter() {
    state.equipFilterCat = "ALL";
    state.equipSearch = "";
    state.equipSort = "default";
    renderCatalogView();
  }

  function showAddModelModal() {
    document.getElementById("addModelFormWrap")?.classList.toggle("hidden");
  }

  async function submitNewModel() {
    try {
      const fanParts = (
        document.getElementById("nm_fan").value || "#2 | 3.7 | 1100"
      )
        .split("|")
        .map((s) => s.trim());
      const tb = Number(document.getElementById("nm_tb").value || 0);
      const tc = Number(
        document.getElementById("nm_tc").value || Math.round(tb / 2),
      );
      const fb = Number(document.getElementById("nm_fb").value || 0);
      const fc = Number(
        document.getElementById("nm_fc").value || Math.round(fb / 2),
      );
      const pb = Number(document.getElementById("nm_pb").value || 0);
      const pc = Number(
        document.getElementById("nm_pc").value || Math.round(pb / 2),
      );
      const pnb = Number(document.getElementById("nm_pnb").value || 189220000);
      const pnc = Math.round(pnb / 2);
      const sb = 120000000;
      const sc = 60000000;

      await api("/api/catalog/models", {
        method: "POST",
        body: JSON.stringify({
          product_line: document.getElementById("nm_prod").value,
          model_code: document.getElementById("nm_code").value,
          flow_rate: Number(document.getElementById("nm_flow").value || 0),
          tower_cost: tc,
          tower_base: tb,
          fan_model: fanParts[0] || "#2",
          motor_kw: Number(fanParts[1] || 3.7),
          fan_pressure_pa: Number(fanParts[2] || 1100),
          fan_cost: fc,
          fan_base: fb,
          pump_model: document.getElementById("nm_pump").value,
          pump_cost: pc,
          pump_base: pb,
          panel_cost: pnc,
          panel_base: pnb,
          stage_cost: sc,
          stage_base: sb,
        }),
      });
      await loadBootstrap();
      renderAll();
      toast("Đã thêm Model tháp mới thành công!");
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  async function submitNewEquip() {
    try {
      await api("/api/catalog/equipment", {
        method: "POST",
        body: JSON.stringify({
          category: document.getElementById("ne_cat").value,
          name_jp: document.getElementById("ne_jp").value,
          name_vi: document.getElementById("ne_vi").value,
          specs: document.getElementById("ne_specs").value,
          unit: document.getElementById("ne_unit").value,
          cost_price: Number(document.getElementById("ne_cost").value || 0),
          base_price: Number(document.getElementById("ne_base").value || 0),
          origin_note: document.getElementById("ne_note").value,
        }),
      });
      await loadBootstrap();
      renderAll();
      toast("Đã thêm Thiết bị / Dịch vụ mới!");
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  async function deleteEquip(id) {
    if (!confirm("Xóa mục này khỏi danh mục?")) return;
    try {
      await api(`/api/catalog/equipment/${id}`, { method: "DELETE" });
      await loadBootstrap();
      renderCatalogView();
      toast("Đã xóa khỏi danh mục.");
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  async function resyncDefaultExcel() {
    try {
      const res = await api("/api/catalog/import-excel", {
        method: "POST",
        body: JSON.stringify({}),
      });
      await loadBootstrap();
      renderAll();
      toast(
        `Đã đồng bộ ${res.importedModelsCount} model và ${res.importedInstrumentsCount} thiết bị đo từ Data báo giá.xlsx!`,
      );
    } catch (err) {
      toast("Lỗi đồng bộ Excel: " + err.message);
    }
  }

  function uploadExcelCatalog(inputEl) {
    const file = inputEl.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const base64 = e.target.result.split(",")[1];
        const res = await api("/api/catalog/import-excel", {
          method: "POST",
          body: JSON.stringify({ fileBase64: base64 }),
        });
        await loadBootstrap();
        renderAll();
        toast(
          `Import Excel thành công: ${res.importedModelsCount} model, ${res.importedInstrumentsCount} thiết bị đo!`,
        );
      } catch (err) {
        toast("Lỗi Import Excel: " + err.message);
      }
    };
    reader.readAsDataURL(file);
  }

  // ===========================================================================
  // TAB 6: QUẢN LÝ TÀI KHOẢN & PHÂN QUYỀN CHI TIẾT (RBAC & AUDIT LOGS)
  // ===========================================================================
  async function loadAndRenderUsersTab() {
    try {
      const data = await api("/api/users");
      state.usersAdminList = data.users || [];
      state.auditLogs = data.audit_logs || [];
      state.rolePresets = data.role_presets || {};
      document.getElementById("usersCountBadge").textContent =
        state.usersAdminList.length;
      renderUsersTab();
    } catch (err) {
      toast("Lỗi tải danh sách tài khoản: " + err.message);
    }
  }

  function renderUsersTab() {
    const container = document.getElementById("view-users");
    if (!container) return;

    const canManageUsers = state.permissions.canManageUsers;
    const users = state.usersAdminList;
    const adminCount = users.filter(
      (u) => u.role === "admin" || u.role === "manager",
    ).length;
    const saleCount = users.filter(
      (u) => u.role === "sale" || u.role === "sale_own",
    ).length;
    const lockedCount = users.filter((u) => !u.is_active).length;

    const permShortLabels = {
      canViewCost: "Xem Giá Cost",
      canApproveQuote: "Duyệt BG",
      canManageCatalog: "QL Danh mục & Excel",
      canManageUsers: "QL Tài khoản",
      canViewAllQuotes: "Xem tất cả BG",
      canDeleteQuote: "Xóa BG",
      canExportExcel: "Xuất Excel",
    };

    container.innerHTML = `
      <!-- COMPACT KPI OVERVIEW -->
      <div class="users-kpi-grid">
        <div class="kpi-box">
          <span class="kpi-label">Tổng tài khoản</span>
          <span class="kpi-val">${users.length}</span>
        </div>
        <div class="kpi-box amber">
          <span class="kpi-label">BGĐ / Quản lý (Cost & Duyệt)</span>
          <span class="kpi-val">${adminCount}</span>
        </div>
        <div class="kpi-box green">
          <span class="kpi-label">Nhân viên KD (Sale)</span>
          <span class="kpi-val">${saleCount}</span>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">Đang đăng nhập</span>
          <span class="kpi-val">${esc(state.currentUser?.full_name || "")}</span>
        </div>
      </div>

      <!-- DANH SÁCH TÀI KHOẢN & PHÂN QUYỀN -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quản Lý Tài Khoản Người Dùng & Phân Quyền Chi Tiết (Granular RBAC)</h2>
            <p style="margin:4px 0 0;font-size:12.5px;color:var(--muted)">
              Phân quyền chi tiết theo vai trò (Admin / Quản lý / Sale) hoặc tùy chỉnh từng quyền riêng biệt cho mỗi cá nhân.
            </p>
          </div>
          <div class="row">
            <button class="btn" onclick="App.openChangePasswordModal()">
              ${iconSvg("lock")} Đổi mật khẩu của tôi
            </button>
            ${
              canManageUsers
                ? `
              <button class="btn btn-primary" onclick="App.openUserPermModal(null)">
                + Tạo Tài Khoản Mới & Phân Quyền
              </button>
            `
                : `
              <span class="status-pill status-pending_approval">Bạn đang ở chế độ Xem phân quyền (Chỉ Admin/Quản lý mới sửa được quyền)</span>
            `
            }
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tài khoản (Username)</th>
                <th style="min-width:170px;">Họ và Tên / Liên hệ</th>
                <th style="min-width:140px;">Chức danh trên Báo giá</th>
                <th style="min-width:115px;">Vai trò chính</th>
                <th style="min-width:240px;">Các quyền được cấp (Chi tiết)</th>
                <th class="c">Số BG</th>
                <th class="c">Trạng thái</th>
                <th style="min-width:115px;">Đăng nhập cuối</th>
                <th class="c">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${users
                .map((u) => {
                  const p = u.permissions || {};
                  const rClass =
                    u.role === "admin"
                      ? "admin"
                      : u.role === "manager"
                        ? "manager"
                        : "sale";
                  const isSelf = u.id === state.currentUser?.id;
                  return `
                  <tr style="${!u.is_active ? "opacity:0.65;background:#f8fafc;" : ""}">
                    <td>
                      <strong style="color:var(--navy)">${esc(u.username)}</strong>
                      ${isSelf ? '<span class="tag-included" style="margin-left:4px">Bạn</span>' : ""}
                    </td>
                    <td>
                      <strong>${esc(u.full_name)}</strong>
                      <div style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;">
                        <span style="display:inline-flex;align-items:center;gap:3px;">${iconSvg("phone", "width:12px;height:12px;")} ${esc(u.phone || "—")}</span>
                        <span>·</span>
                        <span style="display:inline-flex;align-items:center;gap:3px;">${iconSvg("mail", "width:12px;height:12px;")} ${esc(u.email || "—")}</span>
                      </div>
                    </td>
                    <td>
                      <div>${esc(u.title_vi || "—")}</div>
                      <div style="font-size:11.5px;color:var(--muted)">${esc(u.title_jp || "")}</div>
                    </td>
                    <td>
                      <span class="role-badge ${rClass}">${esc(ROLE_LABELS[u.role] || u.role)}</span>
                    </td>
                    <td style="max-width: 340px;">
                      ${Object.keys(permShortLabels)
                        .map(
                          (k) => `
                        <span class="perm-tag ${p[k] ? "on" : "off"}">
                          ${p[k] ? iconSvg("check", "width:11px;height:11px;") : iconSvg("x", "width:11px;height:11px;")} ${permShortLabels[k]}
                        </span>
                      `,
                        )
                        .join("")}
                    </td>
                    <td class="c"><strong>${u.quotes_count || 0}</strong></td>
                    <td class="c">
                      ${
                        u.is_active
                          ? '<span class="status-pill status-approved">Hoạt động</span>'
                          : '<span class="status-pill status-rejected">Đã khóa</span>'
                      }
                    </td>
                    <td style="font-size:12px;color:var(--muted)">
                      ${esc(u.last_login || "Chưa ĐN")}
                    </td>
                    <td class="c">
                      <div class="row" style="justify-content:center;gap:4px;flex-wrap:nowrap;">
                        ${
                          canManageUsers
                            ? `
                          <button class="btn btn-sm btn-navy" onclick="App.openUserPermModal(${u.id})">
                            ${iconSvg("edit")} Sửa & Phân quyền
                          </button>
                          ${
                            !isSelf
                              ? `
                            <button class="btn btn-sm" onclick="App.toggleUserActive(${u.id}, ${u.is_active ? 0 : 1})"
                                    title="${u.is_active ? "Khóa tài khoản" : "Mở khóa tài khoản"}">
                              ${u.is_active ? `${iconSvg("lock")} Khóa` : `${iconSvg("unlock")} Mở`}
                            </button>
                            <button class="btn btn-sm btn-danger" onclick="App.deleteUserAccount(${u.id})">
                              ${iconSvg("trash")}
                            </button>
                          `
                              : ""
                          }
                        `
                            : '<span style="font-size:12px;color:var(--muted)">—</span>'
                        }
                      </div>
                    </td>
                  </tr>
                `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      <!-- MA TRẬN PHÂN QUYỀN & NHẬT KÝ HOẠT ĐỘNG -->
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Phân Quyền Mặc Định Theo Vai Trò</h3>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Quyền hạn chức năng</th>
                  <th class="c">Admin / GĐ</th>
                  <th class="c">Quản lý KD</th>
                  <th class="c">NV Sale</th>
                  <th class="c">Sale (Cá nhân)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Tra cứu cấu hình & Lập báo giá</td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td>
                </tr>
                <tr>
                  <td><strong>Xem Giá Cost nội bộ & Lợi nhuận</strong></td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td>
                </tr>
                <tr>
                  <td><strong>Phê duyệt báo giá (Duyệt giá báo)</strong></td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td>
                </tr>
                <tr>
                  <td><strong>Quản lý Danh mục & Import Excel</strong></td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td>
                </tr>
                <tr>
                  <td>Xem Báo giá của tất cả nhân viên</td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")} (Chỉ cá nhân)</td>
                </tr>
                <tr>
                  <td>Xóa Hồ sơ Báo giá</td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td>
                </tr>
                <tr>
                  <td><strong>Quản lý Tài khoản & Phân quyền</strong></td>
                  <td class="c">${iconSvg("checkCircle", "color:var(--green)")}</td><td class="c">Tùy cấp</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td><td class="c">${iconSvg("xCircle", "color:#94a3b8")}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Nhật Ký Hoạt Động & Bảo Mật Gần Đây (Audit Logs)</h3>
            <span style="font-size:12px;color:var(--muted)">40 hoạt động gần nhất</span>
          </div>
          <div class="table-wrap" style="max-height: 290px; overflow-y: auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Tài khoản</th>
                  <th>Hành động</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                ${state.auditLogs
                  .map(
                    (log) => `
                  <tr>
                    <td style="font-size:11.5px;white-space:nowrap;color:var(--muted)">${esc(log.created_at)}</td>
                    <td><strong>${esc(log.username)}</strong></td>
                    <td><span class="tag-included">${esc(log.action)}</span></td>
                    <td style="font-size:12.5px;">${esc(log.details)}</td>
                  </tr>
                `,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function openUserPermModal(userId) {
    const existing = userId
      ? state.usersAdminList.find((u) => u.id === userId)
      : null;
    state.editingUser = existing
      ? JSON.parse(JSON.stringify(existing))
      : {
          id: null,
          username: "",
          password: "123456",
          full_name: "",
          email: "",
          phone: "",
          role: "sale",
          title_vi: "Nhân viên Kinh doanh",
          title_jp: "担当者",
          is_active: 1,
          permissions: {
            ...(state.rolePresets?.sale || {
              canViewCost: false,
              canApproveQuote: false,
              canManageCatalog: false,
              canManageUsers: false,
              canViewAllQuotes: true,
              canDeleteQuote: false,
              canExportExcel: false,
            }),
          },
        };

    renderUserPermModalContent();
    document.getElementById("userPermModal")?.classList.remove("hidden");
  }

  function closeUserPermModal() {
    document.getElementById("userPermModal")?.classList.add("hidden");
  }

  function renderUserPermModalContent() {
    const u = state.editingUser;
    if (!u) return;
    const body = document.getElementById("userPermModalBody");
    if (!body) return;

    const isEdit = Boolean(u.id);
    const p = u.permissions || {};

    body.innerHTML = `
      <div class="card-header">
        <h3 class="card-title">
          ${isEdit ? `${iconSvg("edit")} Chỉnh Sửa Tài Khoản & Phân Quyền: ${esc(u.full_name)} (${esc(u.username)})` : `${iconSvg("userPlus")} Tạo Tài Khoản Người Dùng Mới & Phân Quyền`}
        </h3>
        <button class="btn btn-sm" onclick="App.closeUserPermModal()" aria-label="Đóng">${iconSvg("x")}</button>
      </div>

      <form onsubmit="App.submitUserPermForm(event)">
        <div class="grid-2" style="gap: 12px; margin-bottom: 14px;">
          <label class="field">
            Tên đăng nhập (Username) *
            <input type="text" id="uf_username" value="${esc(u.username)}" ${isEdit ? 'disabled style="background:#f1f5f9"' : "required"} placeholder="VD: sale_nam">
          </label>
          <label class="field">
            ${isEdit ? "Đặt lại mật khẩu mới (Để trống nếu giữ nguyên)" : "Mật khẩu khởi tạo *"}
            <input type="text" id="uf_password" value="${isEdit ? "" : esc(u.password || "123456")}" ${isEdit ? "" : "required"} placeholder="${isEdit ? "Nhập mật khẩu mới nếu muốn đổi..." : "Mặc định: 123456"}">
          </label>
          <label class="field">
            Họ và Tên nhân sự *
            <input type="text" id="uf_fullname" value="${esc(u.full_name)}" required placeholder="VD: Mr Nguyễn Văn Nam">
          </label>
          <label class="field">
            Số điện thoại
            <input type="text" id="uf_phone" value="${esc(u.phone || "")}" placeholder="VD: 0908-xxx-xxx">
          </label>
          <label class="field">
            Email
            <input type="email" id="uf_email" value="${esc(u.email || "")}" placeholder="nam@kyowakako.vn">
          </label>
          <label class="field">
            Trạng thái tài khoản
            <select id="uf_active">
              <option value="1" ${u.is_active ? "selected" : ""}>Đang hoạt động (Cho phép đăng nhập)</option>
              <option value="0" ${!u.is_active ? "selected" : ""}>Khóa tài khoản (Chặn đăng nhập)</option>
            </select>
          </label>
          <label class="field">
            Chức danh Tiếng Việt
            <input type="text" id="uf_title_vi" value="${esc(u.title_vi || "")}" placeholder="VD: Nhân viên Kinh doanh / Người duyệt">
          </label>
          <label class="field">
            Chức danh Tiếng Nhật (承認者 / 担当者)
            <input type="text" id="uf_title_jp" value="${esc(u.title_jp || "")}" placeholder="VD: 担当者 hoặc 承認者">
          </label>
        </div>

        <div style="background: var(--navy-light); padding: 12px; border-radius: 8px; margin-bottom: 14px;">
          <label class="field">
            Vai Trò (Tự động áp dụng bộ quyền chuẩn bên dưới):
            <select id="uf_role" onchange="App.onRolePresetSelect(this.value)" style="font-weight:700;">
              <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin / Ban Giám Đốc (Toàn quyền hệ thống)</option>
              <option value="manager" ${u.role === "manager" ? "selected" : ""}>Quản lý Kinh doanh (Xem Giá Cost, Duyệt BG, Quản lý danh mục)</option>
              <option value="sale" ${u.role === "sale" ? "selected" : ""}>Nhân viên Kinh doanh - Sale (Ẩn Giá Cost, Lập & Xuất BG)</option>
              <option value="sale_own" ${u.role === "sale_own" ? "selected" : ""}>Nhân viên Sale giới hạn (Ẩn Giá Cost, Chỉ xem BG cá nhân)</option>
            </select>
          </label>
        </div>

        <strong style="color:var(--navy); display:block; margin-bottom:8px;">
          Cấu Hình Từng Quyền Hạn Chi Tiết (Có thể bật/tắt tùy chỉnh riêng cho tài khoản này):
        </strong>
        <div class="grid-2" style="gap: 8px; margin-bottom: 18px;">
          ${PERM_DEFINITIONS.map(
            (pd) => `
            <label class="perm-check-card">
              <input type="checkbox" id="perm_${pd.key}" ${p[pd.key] ? "checked" : ""}
                     onchange="App.onToggleUserPermCheck('${pd.key}', this.checked)">
              <div>
                <div style="font-weight:700; color:var(--navy-dark); font-size:13px;">${esc(pd.label)}</div>
                <div style="font-size:11.5px; color:var(--muted); margin-top:2px;">${esc(pd.desc)}</div>
              </div>
            </label>
          `,
          ).join("")}
        </div>

        <div class="row" style="justify-content: flex-end;">
          <button type="button" class="btn" onclick="App.closeUserPermModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">
            ${iconSvg("save")} ${isEdit ? "Lưu Cập Nhật & Phân Quyền" : "Tạo Tài Khoản Mới"}
          </button>
        </div>
      </form>
    `;
  }

  function onRolePresetSelect(role) {
    if (!state.editingUser) return;
    // Sync form inputs before re-rendering checkboxes
    syncUserModalInputsToState();
    state.editingUser.role = role;
    const preset = state.rolePresets?.[role];
    if (preset) {
      state.editingUser.permissions = { ...preset };
    }
    if (role === "admin") {
      state.editingUser.title_vi = "Ban Giám Đốc / Người duyệt";
      state.editingUser.title_jp = "承認者 (Admin)";
    } else if (role === "manager") {
      state.editingUser.title_vi = "Quản lý Kinh doanh / Người duyệt";
      state.editingUser.title_jp = "営業部・承認者";
    } else {
      state.editingUser.title_vi = "Nhân viên Kinh doanh";
      state.editingUser.title_jp = "担当者";
    }
    renderUserPermModalContent();
  }

  function onToggleUserPermCheck(key, checked) {
    if (!state.editingUser) return;
    state.editingUser.permissions = state.editingUser.permissions || {};
    state.editingUser.permissions[key] = Boolean(checked);
  }

  function syncUserModalInputsToState() {
    const u = state.editingUser;
    if (!u) return;
    const un = document.getElementById("uf_username");
    if (un && !u.id) u.username = un.value.trim();
    const pw = document.getElementById("uf_password");
    if (pw) u.password = pw.value;
    const fn = document.getElementById("uf_fullname");
    if (fn) u.full_name = fn.value.trim();
    const ph = document.getElementById("uf_phone");
    if (ph) u.phone = ph.value.trim();
    const em = document.getElementById("uf_email");
    if (em) u.email = em.value.trim();
    const ac = document.getElementById("uf_active");
    if (ac) u.is_active = Number(ac.value);
    const tv = document.getElementById("uf_title_vi");
    if (tv) u.title_vi = tv.value.trim();
    const tj = document.getElementById("uf_title_jp");
    if (tj) u.title_jp = tj.value.trim();
    const rl = document.getElementById("uf_role");
    if (rl) u.role = rl.value;
  }

  async function submitUserPermForm(e) {
    e.preventDefault();
    syncUserModalInputsToState();
    const u = state.editingUser;
    if (!u) return;

    try {
      if (u.id) {
        await api(`/api/users/${u.id}`, {
          method: "PUT",
          body: JSON.stringify({
            full_name: u.full_name,
            email: u.email,
            phone: u.phone,
            role: u.role,
            title_vi: u.title_vi,
            title_jp: u.title_jp,
            is_active: u.is_active,
            permissions: u.permissions,
            newPassword: u.password || "",
          }),
        });
        toast(`Đã cập nhật tài khoản & phân quyền cho ${u.full_name}!`);
      } else {
        await api("/api/users", {
          method: "POST",
          body: JSON.stringify({
            username: u.username,
            password: u.password || "123456",
            full_name: u.full_name,
            email: u.email,
            phone: u.phone,
            role: u.role,
            title_vi: u.title_vi,
            title_jp: u.title_jp,
            is_active: u.is_active,
            permissions: u.permissions,
          }),
        });
        toast(`Đã tạo tài khoản ${u.username} thành công!`);
      }
      closeUserPermModal();
      await loadBootstrap();
      await loadAndRenderUsersTab();
      renderAll();
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  async function toggleUserActive(id, nextActive) {
    const target = state.usersAdminList.find((u) => u.id === id);
    if (!target) return;
    try {
      await api(`/api/users/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          ...target,
          is_active: nextActive,
        }),
      });
      await loadAndRenderUsersTab();
      toast(
        nextActive
          ? `Đã mở khóa tài khoản ${target.username}`
          : `Đã khóa tài khoản ${target.username}`,
      );
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  async function deleteUserAccount(id) {
    const target = state.usersAdminList.find((u) => u.id === id);
    if (!target) return;
    if (
      !confirm(
        `Bạn có chắc chắn muốn xóa tài khoản "${target.full_name}" (${target.username})?`,
      )
    )
      return;
    try {
      await api(`/api/users/${id}`, { method: "DELETE" });
      await loadBootstrap();
      await loadAndRenderUsersTab();
      toast(`Đã xóa tài khoản ${target.username}.`);
    } catch (err) {
      toast("Lỗi xóa tài khoản: " + err.message);
    }
  }

  // ===========================================================================
  // HỆ THỐNG THÔNG BÁO (NOTIFICATIONS BELL & REALTIME POLLING)
  // ===========================================================================
  function renderNotifications() {
    const badge = document.getElementById("notifBadge");
    const titleEl = document.getElementById("notifHeaderTitle");
    const listEl = document.getElementById("notifListContainer");
    const unread = Number(state.unreadNotifications || 0);

    if (badge) {
      if (unread > 0) {
        badge.textContent = unread > 99 ? "99+" : String(unread);
        badge.classList.remove("hidden");
      } else {
        badge.textContent = "0";
        badge.classList.add("hidden");
      }
    }

    if (titleEl) {
      titleEl.textContent =
        unread > 0 ? `Thông báo (${unread} mới)` : "Thông báo";
    }

    if (!listEl) return;
    if (!state.notifications || state.notifications.length === 0) {
      listEl.innerHTML =
        '<div class="notif-empty">Hiện chưa có thông báo nào.</div>';
      return;
    }

    const stripEmoji = (s) =>
      String(s || "")
        .replace(
          /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}]/gu,
          "",
        )
        .trim();

    listEl.innerHTML = state.notifications
      .map(
        (n) => `
      <button type="button" class="notif-item ${n.is_read ? "" : "unread"}" onclick="App.openNotification(${n.id})">
        <div class="notif-item-body">
          <div class="notif-item-title">${esc(stripEmoji(n.title))}</div>
          <div class="notif-item-msg">${esc(stripEmoji(n.message))}</div>
          <div class="notif-item-time">
            <span style="display:inline-flex;align-items:center;gap:4px;">${iconSvg("clock", "width:11px;height:11px;")} ${esc(formatDateTimeVN(n.created_at))}</span>
            <span>${n.quote_number ? `Mở ${esc(n.quote_number)} →` : ""}</span>
          </div>
        </div>
        ${n.is_read ? "" : '<span class="notif-unread-dot" title="Chưa đọc"></span>'}
      </button>
    `,
      )
      .join("");
  }

  function toggleNotifDropdown(e) {
    if (e) e.stopPropagation();
    closeUserDropdown();
    const menu = document.getElementById("notifDropdownMenu");
    if (!menu) return;
    const willOpen = menu.classList.contains("hidden");
    menu.classList.toggle("hidden");
    if (willOpen) {
      pollNotifications(true);
    }
  }

  function closeNotifDropdown() {
    document.getElementById("notifDropdownMenu")?.classList.add("hidden");
  }

  async function openNotification(notifId) {
    const n = (state.notifications || []).find((x) => x.id === notifId);
    closeNotifDropdown();
    if (!n) return;

    if (!n.is_read) {
      n.is_read = 1;
      state.unreadNotifications = Math.max(0, state.unreadNotifications - 1);
      renderNotifications();
      api(`/api/notifications/${notifId}/read`, { method: "POST" }).catch(
        () => {},
      );
    }

    try {
      await loadBootstrap();
      if (n.type === "deleted") {
        state.showDeletedTrash = true;
        showTab("quotes");
        return;
      }
      if (n.quote_id) {
        const exists = state.quotations.some((q) => q.id === n.quote_id);
        if (exists) {
          await openQuoteToTab(n.quote_id, n.target_tab || "flow2");
          return;
        }
      }
      if (n.target_tab) {
        showTab(n.target_tab);
      }
    } catch (err) {
      toast("Không thể mở mục thông báo: " + err.message);
    }
  }

  async function markAllNotificationsRead() {
    try {
      await api("/api/notifications/read-all", { method: "POST" });
      (state.notifications || []).forEach((n) => {
        n.is_read = 1;
      });
      state.unreadNotifications = 0;
      renderNotifications();
      toast("Đã đánh dấu đã đọc tất cả thông báo.");
    } catch (err) {
      toast("Lỗi: " + err.message);
    }
  }

  function clearReadNotifications() {
    const readCount = (state.notifications || []).filter(
      (n) => n.is_read,
    ).length;
    if (readCount === 0) {
      toast("Hiện không có thông báo đã đọc nào để xóa.");
      return;
    }

    openConfirmModal({
      title: "Xác Nhận Xóa Thông Báo Đã Đọc",
      okText: "Xác nhận Xóa",
      isDanger: true,
      messageHtml: `
        Bạn có chắc chắn muốn xóa <strong>${readCount} thông báo đã đọc</strong> khỏi danh sách thông báo của bạn không?
        <div style="margin-top:8px;font-size:12.5px;color:var(--muted);">
          (Các thông báo chưa đọc vẫn sẽ được giữ nguyên.)
        </div>
      `,
      onConfirm: async () => {
        try {
          await api("/api/notifications/clear-read", { method: "DELETE" });
          state.notifications = (state.notifications || []).filter(
            (n) => !n.is_read,
          );
          renderNotifications();
          toast(`Đã xóa ${readCount} thông báo đã đọc.`);
        } catch (err) {
          toast("Lỗi: " + err.message);
        }
      },
    });
  }

  async function pollNotifications(silent = false) {
    if (!state.authToken || state.syncInFlight) return;
    state.syncInFlight = true;
    try {
      // Mã 19 & Mã 21: Đồng bộ định kỳ danh sách báo giá, thùng rác, trạng thái BG đang mở & thông báo mỗi 12 giây
      const activeIdQuery = state.activeQuote?.id
        ? `?active_id=${state.activeQuote.id}`
        : "";
      const data = await api(`/api/sync${activeIdQuery}`);
      const incomingNotifs = data.notifications || [];
      const newestUnread = incomingNotifs.find(
        (n) => !n.is_read && n.id > state.lastSeenNotifId,
      );
      if (newestUnread && !silent && state.lastSeenNotifId > 0) {
        const cleanTitle = String(newestUnread.title || "")
          .replace(
            /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}]/gu,
            "",
          )
          .trim();
        toast(`Thông báo mới: ${cleanTitle}`);
      }
      if (incomingNotifs.length > 0) {
        state.lastSeenNotifId = Math.max(
          state.lastSeenNotifId,
          incomingNotifs[0].id,
        );
      }
      state.notifications = incomingNotifs;
      state.unreadNotifications = Number(data.unread_notifications || 0);
      renderNotifications();

      const incomingQuotes = data.quotations || [];
      const incomingDeleted = data.deleted_quotations || [];
      const nextFp =
        computeQuotesFingerprint(incomingQuotes) +
        "##" +
        computeQuotesFingerprint(incomingDeleted);
      const quotesChanged = nextFp !== state.lastQuotesFingerprint;
      state.quotations = incomingQuotes;
      state.deletedQuotations = incomingDeleted;
      state.lastQuotesFingerprint = nextFp;

      const qBadge = document.getElementById("quotesCountBadge");
      if (qBadge) qBadge.textContent = String(state.quotations.length);

      // Mã 21(5)/(a) & Quyền theo PIC: Nếu báo giá đang mở vừa bị xóa/hủy/thay thế/chuyển PIC/đổi trạng thái khóa ở phiên khác -> ĐỒNG BỘ & KHÓA NGAY!
      const meta = data.active_quote_meta;
      if (meta && state.activeQuote && state.activeQuote.id === meta.id) {
        const becameDeleted =
          Number(meta.is_deleted || 0) === 1 &&
          Number(state.activeQuote.is_deleted || 0) !== 1;
        const becameCancelled =
          meta.status === "cancelled" &&
          state.activeQuote.status !== "cancelled";
        const becameSuperseded =
          meta.status === "superseded" &&
          state.activeQuote.status !== "superseded";
        const becamePending =
          meta.status === "pending_approval" &&
          state.activeQuote.status !== "pending_approval";
        const becameApprovedOrSent =
          (meta.status === "approved" || meta.status === "sent") &&
          !["approved", "sent"].includes(state.activeQuote.status);
        const oldPicUser = resolveQuotePicUsername(state.activeQuote);
        const newPicUser = resolveQuotePicUsername(meta);
        const picChanged = Boolean(newPicUser && oldPicUser !== newPicUser);

        if (
          becameDeleted ||
          becameCancelled ||
          becameSuperseded ||
          becamePending ||
          becameApprovedOrSent ||
          picChanged
        ) {
          state.activeQuote = meta;
          markActiveQuoteClean();
          updateActiveQuoteBadge();
          if (state.activeTab === "flow2") renderFlow2();
          if (state.activeTab === "print") renderPrintView();
          if (picChanged) {
            if (isCurrentUserQuotePic(meta)) {
              toast(
                `Bạn vừa được bàn giao quyền phụ trách (PIC) báo giá ${meta.quote_number}. Đã mở khóa chỉnh sửa & gửi duyệt!`,
              );
            } else {
              toast(
                `PIC báo giá ${meta.quote_number} đã chuyển sang ${meta.pic_name || newPicUser}. Quyền chỉnh sửa / gửi duyệt của bạn đã tự động khóa.`,
              );
            }
          } else {
            toast(getActiveQuoteLockMessage(meta));
          }
        }
      }

      if (quotesChanged) {
        if (state.activeTab === "quotes") {
          // Làm mới danh sách Tab 4 mà vẫn giữ nguyên ô tìm kiếm & vị trí con trỏ
          const activeEl = document.activeElement;
          const wasSearchFocused =
            activeEl && activeEl.id === "quoteSearchInput";
          const selStart = wasSearchFocused ? activeEl.selectionStart : null;
          const selEnd = wasSearchFocused ? activeEl.selectionEnd : null;
          renderQuotesList();
          if (wasSearchFocused) {
            const nextInput = document.getElementById("quoteSearchInput");
            if (nextInput) {
              nextInput.focus();
              try {
                if (selStart !== null && selEnd !== null)
                  nextInput.setSelectionRange(selStart, selEnd);
              } catch {}
            }
          }
        }

        if (
          state.activeQuote &&
          state.activeQuote.id &&
          Number(state.activeQuote.is_deleted || 0) !== 1
        ) {
          const remote = incomingQuotes.find(
            (x) => x.id === state.activeQuote.id,
          );
          if (remote) {
            const verChanged =
              Number(remote.edit_version || 1) !==
              Number(state.activeQuote.edit_version || 1);
            const statusChanged = remote.status !== state.activeQuote.status;
            if (verChanged || statusChanged) {
              const isActivelyEditing =
                state.activeTab === "flow2" &&
                state.activeQuoteDirty &&
                canUserEditQuote(state.activeQuote);
              if (isActivelyEditing) {
                // Mã 18: Giữ nguyên dữ liệu & version cũ của người đang sửa để không ghi đè mất công; hiện banner cảnh báo
                state.activeQuoteRemoteUpdate = {
                  updated_by_name:
                    remote.updated_by_name ||
                    remote.updated_by ||
                    "người dùng khác",
                  updated_at: remote.updated_at || "",
                  edit_version: remote.edit_version,
                  status: remote.status,
                };
                renderRemoteUpdateBanner();
              } else {
                // Tự đồng bộ trạng thái & nội dung mới nhất cho các phiên đang xem / chưa chỉnh sửa (Mã 19)
                try {
                  const fresh = await api(`/api/quotations/${remote.id}`);
                  state.activeQuote = fresh;
                  state.revisionsList = fresh.revisions || [];
                  markActiveQuoteClean();
                  updateActiveQuoteBadge();
                  if (state.activeTab === "flow2") renderFlow2();
                  if (state.activeTab === "print") renderPrintView();
                } catch {}
              }
            }
          }
        }
      }
    } catch {
    } finally {
      state.syncInFlight = false;
    }
  }

  function startNotifPolling() {
    stopNotifPolling();
    state.notifPollTimer = setInterval(() => {
      if (state.authToken && !document.hidden) {
        pollNotifications(false);
      }
    }, 12000);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.authToken) {
      pollNotifications(true);
    }
  });

  function stopNotifPolling() {
    if (state.notifPollTimer) {
      clearInterval(state.notifPollTimer);
      state.notifPollTimer = null;
    }
  }

  function toggleUserDropdown(e) {
    if (e) e.stopPropagation();
    closeNotifDropdown();
    document.getElementById("userDropdownMenu")?.classList.toggle("hidden");
  }

  function closeUserDropdown() {
    document.getElementById("userDropdownMenu")?.classList.add("hidden");
  }

  document.addEventListener("click", (e) => {
    const wrap = document.getElementById("userMenuWrap");
    if (wrap && !wrap.contains(e.target)) {
      closeUserDropdown();
    }
    const notifWrap = document.getElementById("notifMenuWrap");
    if (notifWrap && !notifWrap.contains(e.target)) {
      closeNotifDropdown();
    }
  });

  function toggleMobileA4Fit() {
    state.fitMobileA4 = state.fitMobileA4 === false ? true : false;
    renderPrintView();
  }

  window.addEventListener("resize", () => {
    if (state.activeTab === "print") {
      renderPrintView();
    }
  });

  document.addEventListener("DOMContentLoaded", init);

  return {
    submitLogin,
    toggleLoginPassVisibility,
    logout,
    toggleUserDropdown,
    closeUserDropdown,
    toggleNotifDropdown,
    closeNotifDropdown,
    openNotification,
    markAllNotificationsRead,
    clearReadNotifications,
    openChangePasswordModal,
    closeChangePasswordModal,
    submitChangePassword,
    closeConfirmModal,
    executeConfirmedAction,
    toggleMobileA4Fit,
    showTab,
    setF1Product,
    setF1Model,
    setF1FlowSearch,
    setF1Project,
    selectRecommendedModel,
    toggleF1Component,
    toggleF1DefaultInst,
    resetF1Components,
    setF1SpecLevel,
    setF1MgmtPercent,
    setF1VatPercent,
    setF1NoteInstallTrans,
    applyF1NotePreset,
    startDetailedFromF1,
    onChangeQuoteFlowType: guardQuoteEdit(onChangeQuoteFlowType),
    updateQField: guardQuoteEdit(updateQField),
    onSelectApproverUser: guardQuoteEdit(onSelectApproverUser),
    onSelectPicUser: guardQuoteEdit(onSelectPicUser),
    updateTermField: guardQuoteEdit(updateTermField),
    onChangeDeliveryPlaceType: guardQuoteEdit(onChangeDeliveryPlaceType),
    onInputDeliveryPlaceCustom: guardQuoteEdit(onInputDeliveryPlaceCustom),
    onQuickSelectDeliveryPlaceInPrint: guardQuoteEdit(
      onQuickSelectDeliveryPlaceInPrint,
    ),
    onQuickSaveCustomDeliveryPlaceInPrint: guardQuoteEdit(
      onQuickSaveCustomDeliveryPlaceInPrint,
    ),
    updatePaymentLines: guardQuoteEdit(updatePaymentLines),
    updateBankCombined: guardQuoteEdit(updateBankCombined),
    applyTermsPreset: guardQuoteEdit(applyTermsPreset),
    toggleAutoCalcMgmt: guardQuoteEdit(toggleAutoCalcMgmt),
    setQuickAddTargetSection,
    setQuickTowerProdLine,
    setQuickTowerModelCode,
    setQuickTowerInsertMode,
    insertTowerIntoSection: guardQuoteEditLive(insertTowerIntoSection),
    addNewAreaWithTower: guardQuoteEditLive(addNewAreaWithTower),
    setQuotePriceDisplayMode: guardQuoteEdit(setQuotePriceDisplayMode),
    setQuoteSpecDetailLevel: guardQuoteEdit(setQuoteSpecDetailLevel),
    setCustomGroupNameInput,
    toggleGroupSelectItem,
    mergeSelectedItemsIntoGroup: guardQuoteEditLive(
      mergeSelectedItemsIntoGroup,
    ),
    ungroupSelectedItems: guardQuoteEditLive(ungroupSelectedItems),
    clearItemMergeGroup: guardQuoteEdit(clearItemMergeGroup),
    toggleItemIncluded: guardQuoteEdit(toggleItemIncluded),
    toggleBundleComponent: guardQuoteEdit(toggleBundleComponent),
    applyNote5InstallPreset: guardQuoteEdit(applyNote5InstallPreset),
    syncNote5FromServices: guardQuoteEdit(syncNote5FromServices),
    handleMgmtFeeModeChange: guardQuoteEdit(handleMgmtFeeModeChange),
    onMgmtFeePercentInput: guardQuoteEdit(onMgmtFeePercentInput),
    onMgmtFeePercentBlur: guardQuoteEdit(onMgmtFeePercentBlur),
    setQuickMgmtFeePercent: guardQuoteEdit(setQuickMgmtFeePercent),
    setQuickAddSelection,
    quickAddEquipment: guardQuoteEditLive(quickAddEquipment),
    updateSectionField: guardQuoteEdit(updateSectionField),
    addSection: guardQuoteEditLive(addSection),
    removeSection: guardQuoteEditLive(removeSection),
    addSystemHeaderItem: guardQuoteEditLive(addSystemHeaderItem),
    resetSectionStt: guardQuoteEdit(resetSectionStt),
    moveItemInSection: guardQuoteEditLive(moveItemInSection),
    addBlankItem: guardQuoteEditLive(addBlankItem),
    removeItem: guardQuoteEditLive(removeItem),
    updateItemStt: guardQuoteEdit(updateItemStt),
    commitItemStt: guardQuoteEdit(commitItemStt),
    convertSystemHeaderToItem: guardQuoteEdit(convertSystemHeaderToItem),
    updateItemField: guardQuoteEdit(updateItemField),
    updateItemPriceCalc: guardQuoteEdit(updateItemPriceCalc),
    handleItemPriceBlur: guardQuoteEdit(handleItemPriceBlur),
    applyBulkFactorToAll: guardQuoteEdit(applyBulkFactorToAll),
    handleBulkFactorBlur: guardQuoteEdit(handleBulkFactorBlur),
    setQuickBulkFactor: guardQuoteEdit(setQuickBulkFactor),
    onVatPercentInput: guardQuoteEdit(onVatPercentInput),
    setQuickVatPercent: guardQuoteEdit(setQuickVatPercent),
    addSubLine: guardQuoteEdit(addSubLine),
    updateSubLine: guardQuoteEdit(updateSubLine),
    removeSubLine: guardQuoteEdit(removeSubLine),
    createBlankQuoteTemplate,
    saveActiveQuotation,
    saveAndSubmitForApproval,
    saveAndSelfApproveQuotation,
    startDirectorTakeoverEdit,
    openTransferPicModal,
    directorSaveAndApproveQuotation,
    openQuoteHistoryModal,
    loadQuotationById,
    createNewRevision,
    changeQuoteStatus,
    openMarkSentModal,
    sendBasicQuote,
    sendBasicQuoteById,
    openCancelQuoteModal,
    withdrawQuoteFromApproval,
    restoreQuote,
    toggleDeletedTrash,
    setPrintTemplate,
    togglePrintPicker,
    togglePrintWatermark,
    setPrintWatermarkOpacity,
    setPrintWatermarkSize,
    printActiveQuote,
    exportActiveQuoteToPdf,
    exportActiveQuoteToWord,
    exportActiveQuoteToExcel,
    setQuoteFilter,
    openQuoteToTab,
    deleteQuote,
    setCatFilterProd,
    setCatModelSearch,
    setCatModelSort,
    toggleCatModelColSort,
    resetCatModelFilter,
    setEquipFilterCat,
    setEquipSearch,
    setEquipSort,
    toggleEquipColSort,
    resetEquipFilter,
    showAddModelModal,
    submitNewModel,
    submitNewEquip,
    deleteEquip,
    resyncDefaultExcel,
    uploadExcelCatalog,
    renderFlow2,
    openUserPermModal,
    closeUserPermModal,
    onRolePresetSelect,
    onToggleUserPermCheck,
    submitUserPermForm,
    toggleUserActive,
    deleteUserAccount,
  };
})();
