import { YimoryLogo } from './components/YimoryLogo';
import { AdminPage } from './pages/AdminPage';
import { OrderUploadPage } from './pages/OrderUploadPage';

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  if (path === '/u' || path.startsWith('/u/')) {
    return <OrderUploadPage />;
  }

  if (path === '/admin' || path.startsWith('/admin/')) {
    return <AdminPage />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <div className="card-minimal w-full max-w-md p-8">
        <YimoryLogo size="lg" />
        <p className="mt-2 text-xs uppercase tracking-[0.2em] text-yimory-muted">
          Yimory Studio
        </p>
        <p className="mt-5 text-sm leading-relaxed text-yimory-muted">
          ระบบส่งรูปภาพสำหรับงานกรอบรูปสั่งทำ
          <br />
          กรุณาเปิดผ่านลิงก์เฉพาะออเดอร์ที่ได้รับจากแอดมินทางแชท
        </p>
        <div className="mt-6 border-t border-yimory-border pt-4">
          <a
            href="/admin"
            className="text-xs text-yimory-muted underline-offset-4 transition hover:text-yimory-coral hover:underline"
          >
            สำหรับทีมงาน YIMORY (เข้าสู่ระบบหลังบ้าน)
          </a>
        </div>
      </div>
    </div>
  );
}

export default App;
