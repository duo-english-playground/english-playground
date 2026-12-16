import './globals.css';
import type { ReactNode } from 'react';
export const metadata = { title: '英语启蒙乐园', description: '四岁英语启蒙：听说优先，每天10-15分钟' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
