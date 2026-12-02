import { Icon } from '../shared/ui';

/** The phone search box's hint, as the shell draws it (search PHONE_HINT; tests/boot.test.ts keeps them the same) */
export const BOOT_HINT = 'Building, architect, style';

/**
 * What the page shows while the app's code loads (LCP, user 2026-11-30). On a phone: the search box and the Category
 * button, drawn in the static page with the shell's own classes, so they stand exactly where the app puts them and the
 * app takes over without a change on screen (e2e/display.spec.ts). They do nothing until then. On a desktop: a line.
 */
export default function Boot() {
  return (
    <div className="boot">
      <p className="boot-line" role="status">
        Loading the atlas
      </p>
      <div className="app is-mobile boot-phone" aria-hidden="true" inert>
        <main className="main">
          <div className="topbar">
            <div className="sbox reach under">
              <Icon name="search" size={16} />
              <input type="search" placeholder={BOOT_HINT} readOnly tabIndex={-1} />
            </div>
            <span className="cat-btn reach">
              <Icon name="grid" size={16} />
            </span>
          </div>
        </main>
      </div>
    </div>
  );
}
