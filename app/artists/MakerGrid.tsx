import Image from "next/image";
import Link from "next/link";
import type { StudioProfile } from "@/lib/artists";
import styles from "./makerGrid.module.css";

type Props = {
  artists: StudioProfile[];
  compact?: boolean;
  onNavigate?: () => void;
};

export default function MakerGrid({ artists, compact = false, onNavigate }: Props) {
  const size = compact ? 80 : 112;
  const Title = compact ? "h4" : "h3";
  return (
    <div className={compact ? `${styles.grid} ${styles.compact}` : styles.grid}>
      {artists.map(({ slug, avatar, name, nameEn }) => (
        <Link key={slug} href={`/artists/${slug}`} prefetch={false} onNavigate={onNavigate}>
          <span>
            <span>
              <Image src={avatar} alt="" width={size} height={size} />
            </span>
          </span>
          <Title>{compact ? nameEn || name : name || nameEn}</Title>
        </Link>
      ))}
    </div>
  );
}
