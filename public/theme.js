// Applies the chosen theme before the first paint (UX redesign §2). A plain
// script: MV3 pages can't run inline scripts. utils/theme.ts writes the key.
(function () {
  var t = "light";
  try {
    var v = localStorage.getItem("striker.theme");
    if (v === "dark" || v === "system") t = v;
  } catch (e) {}
  document.documentElement.setAttribute("data-theme", t);
})();
