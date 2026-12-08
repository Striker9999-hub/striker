// Applies the chosen theme before the first paint (UX redesign §2). Dark
// is the default for new installs; a saved Light or Follow system is kept. A plain
// script: MV3 pages can't run inline scripts. utils/theme.ts writes the key.
(function () {
  var t = "dark";
  try {
    var v = localStorage.getItem("striker.theme");
    if (v === "light" || v === "system") t = v;
  } catch (e) {}
  document.documentElement.setAttribute("data-theme", t);
})();
