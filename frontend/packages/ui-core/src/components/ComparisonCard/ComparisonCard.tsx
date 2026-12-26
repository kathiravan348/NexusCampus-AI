import * as React from "react";
import { SeriesCard, type SeriesCardProps } from "../TrendCard/SeriesCard";

export type ComparisonCardProps = SeriesCardProps;

/** The same figure for several groups side by side, e.g. classes or months. */
export function ComparisonCard(props: ComparisonCardProps): React.ReactElement {
  return <SeriesCard kind="bar" {...props} />;
}
