import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '문턱암호 공동 관리 금고',
  description: '분산 키 관리를 통한 안전한 보안 스토리지',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
