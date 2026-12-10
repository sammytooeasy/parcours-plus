// Public client configuration. The publishable key is designed to be exposed in browsers;
// all data access is enforced by Postgres row-level security. Never put a service-role key here.
window.PP = window.PP || {};
PP.config = {
  supabaseUrl: "https://qyjeltdgmtnzgrgsmrwl.supabase.co",
  supabaseKey: "sb_publishable_yFXpJUL2w7_GzNi2a18_lw_LgLlCJtU",
  // Synthetic demo accounts (no real student data). Both are members of the same workspace.
  demo: { email: "student.demo@parcoursplus.example", password: "Demo-im8FJlUekiVw" },
  demoAdviser: { email: "adviser.demo@parcoursplus.example", password: "Demo-im8FJlUekiVw" }
};
