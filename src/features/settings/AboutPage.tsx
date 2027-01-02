// Settings › About Lekka: what the app does, for someone opening it for the
// first time (decisions #22). Static text, loaded only when needed.
import type { ReactNode } from 'react';
import './about.css';
import { MoreGlyph } from '../../ui/icons';

function Item({ title, children, className }: { readonly title: string; readonly children: ReactNode; readonly className?: string }) {
  return (
    <div className={className ? `about__item ${className}` : 'about__item'}>
      <h3 className="about__title">{title}</h3>
      <p className="about__text">{children}</p>
    </div>
  );
}

export function AboutPage() {
  return (
    <div className="about" data-testid="about">
      <header className="about__head">
        {/* Red in light mode, graphite in dark (decisions #36): about.css shows one. */}
        <img className="about__icon about__icon--light" src={`${import.meta.env.BASE_URL}icons/icon-red.svg`} alt="" width={72} height={72} />
        <img className="about__icon about__icon--dark" src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width={72} height={72} />
        <p className="about__name">Lekka</p>
        <p className="about__lead">A quick, private way to keep track of what you spend and earn.</p>
      </header>

      <h2 className="group-title">Getting Started</h2>
      <div className="group">
        <Item title="Add an Expense">
          Type the amount and tap a tag. That saves it, and you’re ready for the next one.
        </Item>
        <Item title="Add Income">Tap the large amount tile to switch between expense and income.</Item>
        <Item title="Bills, Salary and Other Dates">
          Tap <MoreGlyph className="glyph-inline" />
          <span className="sr-only">Date and Repeat</span> before saving to pick another date or make it repeat. For
          income, you can also choose how much to set aside as savings.
        </Item>
        <Item title="Make the Tags Yours">
          Edit Tags is at the end of the tag list. Put the ones you use most at the top, so they’re always in reach.
        </Item>
        <Item title="Fix a Mistake">Tap anything in History to change or delete it.</Item>
        {/* webapp:// is undocumented (decisions #37). The address is the live site's, wherever this runs. */}
        <Item title="Open It from Control Centre">
          On iPhone, add Lekka to your Home Screen first. In the Shortcuts app, make a shortcut with Open URLs and the
          address <span className="about__address">webapp://ansujay.github.io/lekka/</span>, then add it to Control
          Centre. Apple doesn’t document this, so an iOS update could stop it working. If Lekka ever opens empty, don’t
          add anything there. Open it from the Home Screen instead.
        </Item>
      </div>

      <h2 className="group-title">How the Numbers Work</h2>
      <div className="group">
        <Item title="Under or Over Budget">
          Your budget is your income, less what you set aside as savings. Lekka compares it with your spending for the
          whole month, including repeating bills that are still to come.
        </Item>
        <Item title="Repeating Items">
          Longer bills are shared out, so one big payment doesn’t distort a short period. A yearly bill counts as a
          twelfth in each month, and in full when you look at the year.
        </Item>
        <Item title="Savings">Everything you earned and didn’t spend, including what you set aside.</Item>
        <Item title="Insights">
          See how this period compares with your average, and where it’s heading. Tap a card for its chart.
        </Item>
      </div>

      <h2 className="group-title">Your Data</h2>
      <div className="group">
        <Item title="Only on This Device">
          No account, no ads and no tracking. What you enter is never sent anywhere, and Lekka works offline.
        </Item>
        <Item title="Where You Were">
          Turn on Save Location in Settings to remember where you were when you add an entry for today. It stays on this
          device and in your backups. Only when you tap Location on an entry does that one place open in Google Maps.
        </Item>
        <Item title="Back Up Now and Then">
          Losing your phone or removing the app loses your data too. In Settings, open Manage Data and tap Back Up
          Now, and keep the file somewhere else. A dot on the Settings tab reminds you when it’s time.
        </Item>
        <Item title="Add It to Your Home Screen" className="about__item--install">
          On iPhone, open Lekka in Safari, tap Share, then Add to Home Screen. Do this before you start: Safari and the
          Home Screen app keep separate data.
        </Item>
      </div>
    </div>
  );
}
