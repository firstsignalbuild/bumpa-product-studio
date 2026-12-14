// React 19 reads intrinsic elements from React.JSX, while @shopify/app-bridge-types
// augments the global JSX namespace. Declare the App Bridge elements Studio uses.
import "react";

type BridgeAttrs = React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & Record<string, unknown>;

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "s-app-nav": BridgeAttrs;
      "ui-save-bar": BridgeAttrs;
      "ui-modal": BridgeAttrs;
      "ui-title-bar": BridgeAttrs;
    }
  }
}
