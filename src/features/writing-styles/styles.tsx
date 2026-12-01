'use client';

import { Spark } from '../../components/icons';
import { Headline } from '../../components/ui';
import { Gate } from '../studio/gate';
import { useStudio } from '../studio/provider';
import { BlueprintPanel } from './blueprint-panel';
import { Examples } from './examples';
import styles from './styles.module.css';

export function WritingStyles() {
  const { studio, job } = useStudio();
  const blueprintFirst = !!studio?.active || job?.kind === 'analyze' || !!studio?.analysis;
  return <Gate>{studio && <section className="stack" aria-labelledby="style-heading">
    <div className="row"><Headline blue id="style-heading">Gaya Penulisan</Headline><Spark className={styles.spark} /></div>
    <div className={styles.columns} data-blueprint-first={blueprintFirst}>
      <div className={styles.libraryColumn}><Examples examples={studio.examples} /></div>
      <div className={styles.blueprintColumn}><BlueprintPanel data={studio} /></div>
    </div>
  </section>}</Gate>;
}
