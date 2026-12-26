import * as React from "react";
import { SeriesCard, type SeriesCardProps } from "./SeriesCard";

export type TrendCardProps = SeriesCardProps;

/** One figure over time, oldest first. */
export function TrendCard(props: TrendCardProps): React.ReactElement {
  return <SeriesCard kind="line" {...props} />;
}
