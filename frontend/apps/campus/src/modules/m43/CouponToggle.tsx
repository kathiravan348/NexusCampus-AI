import type { Coupon } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetCouponActive } from "@nexus/services";
import { CirculationActionButton } from "../m39/CirculationActionButton";

/** Switch a coupon off, or back on while it is unexpired and has redemptions left (NEX-310). No confirm needed. */
export function CouponToggle({ coupon }: { coupon: Coupon }) {
  const t = useText();
  const setActive = useSetCouponActive();
  return (
    <CirculationActionButton
      label={t(coupon.active ? "m43.coupon.switchOff" : "m43.coupon.switchOn")}
      conflict="m43.coupon.conflict"
      run={() => setActive.mutateAsync({ couponId: coupon.id, input: { active: !coupon.active } })}
    />
  );
}
