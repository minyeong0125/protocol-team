"use client";
import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

export default function RegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const handleRegister = async () => {
    setLoading(true);
    setError("");

    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    });

    if (signUpError) {
      setError(signUpError.message);
      setLoading(false);
      return;
    }

    if (data.user) {
      await supabase.from("profiles").insert({
        id: data.user.id,
        email,
        name,
      });
    }

    setDone(true);
    setLoading(false);
  };

  if (done) {
    return (
      <div className="min-h-screen bg-[#f5f6f5] flex items-center justify-center p-4">
        <div className="bg-white shadow-sm border border-gray-200 p-8 w-full max-w-md text-center">
          <h2 className="text-xl font-bold text-[#2d3e50] mb-2">가입 완료</h2>
          <Link
            href="/login"
            className="inline-block bg-[#7a9e87] text-white px-6 py-2.5 text-sm font-medium hover:bg-[#5c7a67] transition-colors"
          >
            로그인 페이지로
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f6f5] flex items-center justify-center p-4">
      <div className="bg-white shadow-sm border border-gray-200 p-8 w-full max-w-md">
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <span className="text-sm font-medium text-[#7a9e87]">
              문턱암호 금고
            </span>
          </div>
          <h1 className="text-2xl font-bold text-[#2d3e50]">회원가입</h1>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              이름
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
              placeholder="이름을 입력하시오"
              onKeyDown={(e) => e.key === "Enter" && handleRegister()}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              이메일
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
              placeholder="이메일을 입력하시오"
              onKeyDown={(e) => e.key === "Enter" && handleRegister()}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              비밀번호
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
              placeholder="6자 이상"
              onKeyDown={(e) => e.key === "Enter" && handleRegister()}
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600">
              {error}
            </div>
          )}

          <button
            onClick={handleRegister}
            disabled={loading || !name || !email || !password}
            className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
          >
            {loading ? "가입 중..." : "회원가입"}
          </button>
        </div>

        <p className="text-center text-sm text-gray-500 mt-6">
          <Link
            href="/login"
            className="text-[#7a9e87] font-medium hover:underline"
          >
            로그인
          </Link>
        </p>
      </div>
    </div>
  );
}
