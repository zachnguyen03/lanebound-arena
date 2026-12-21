import { WatchShell } from "./components/WatchShell";
import { WatchPhoneRoot } from "./phone/WatchPhoneRoot";

export default function App() {
  return <WatchPhoneRoot desktop={<WatchShell />} />;
}
