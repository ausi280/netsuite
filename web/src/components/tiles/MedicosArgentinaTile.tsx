import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import styles from './Tile.module.css';

const MotionLink = motion.create(Link);

// Same shape as Tile.tsx's tileVariants - duplicated rather than shared, same convention as
// PostventaTile.tsx, since this tile isn't driven by the generic entities API either.
const tileVariants: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
  },
};

interface MedicosArgentinaTileProps {
  reduceMotion: boolean;
}

/** Dashboard entry point into Médicos Argentina (see MedicosArgentinaPage.tsx and
 * EntitiesResult.canAccessMedicosArgentina). */
export function MedicosArgentinaTile({ reduceMotion }: MedicosArgentinaTileProps) {
  return (
    <MotionLink
      to="/reports/medicos-argentina"
      className={styles.tile}
      variants={reduceMotion ? undefined : tileVariants}
      whileHover={reduceMotion ? undefined : { scale: 1.02 }}
      whileTap={reduceMotion ? undefined : { scale: 0.98 }}
    >
      <div className={styles.topRow}>
        <span className={styles.monogram} aria-hidden="true">
          MD
        </span>
      </div>
      <p className={styles.label}>Médicos Argentina</p>
      <p className={styles.meta}>Contratos por médico y pago mensual</p>
    </MotionLink>
  );
}
