import os
from typing import Any
import requests

from groq_config import create_groq_client, format_groq_error, get_groq_api_key, get_groq_model

SUPPORTED_LANGUAGES = {
    "en": {"code": "en", "name": "English", "native_name": "English", "speech_lang": "en-IN"},
    "te": {"code": "te", "name": "Telugu", "native_name": "తెలుగు", "speech_lang": "te-IN"},
    "hi": {"code": "hi", "name": "Hindi", "native_name": "हिन्दी", "speech_lang": "hi-IN"},
}

TRANSLATION_PROVIDER = os.environ.get("TRANSLATION_PROVIDER", "auto").strip().lower()


def _translate_via_llm(
    text: str,
    source_lang: str,
    target_lang: str,
    medical_context: bool = True,
) -> tuple[str, str]:
    src_name = SUPPORTED_LANGUAGES.get(source_lang, {}).get("name", source_lang)
    tgt_name = SUPPORTED_LANGUAGES[target_lang]["name"]
    system_prompt = (
        f"You are a precise clinical medical translator. Translate the user's message from {src_name} to {tgt_name}. "
        "Preserve exact medical terminology, numbers, medicine names, dosages, and patient safety meaning accurately. "
        "Output ONLY the translated text without quotes, explanations, or markdown."
        if medical_context
        else f"Translate accurately from {src_name} to {tgt_name}. Output ONLY the translated text."
    )

    groq_key = get_groq_api_key()
    gemini_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    has_gemini = bool(gemini_key and gemini_key != "MY_GEMINI_API_KEY")

    errors = []

    if groq_key:
        model_name = get_groq_model()
        client, init_err = create_groq_client()
        if not client:
            errors.append(init_err or "Groq client initialization failed.")
        else:
            try:
                resp = client.chat.completions.create(
                    model=model_name,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": text},
                    ],
                    temperature=0.1,
                    max_tokens=600,
                )
                out = (resp.choices[0].message.content or "").strip().strip('"')
                if out:
                    return out, f"groq:{model_name}"
                errors.append(f"Groq model '{model_name}' returned an empty translation.")
            except Exception as exc:
                err_msg, _ = format_groq_error(exc, model_name)
                errors.append(err_msg)

    if has_gemini:
        try:
            model_name = os.environ.get("GEMINI_RAG_MODEL", "gemini-2.5-flash")
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
            payload = {
                "system_instruction": {"parts": [{"text": system_prompt}]},
                "contents": [{"role": "user", "parts": [{"text": text}]}],
                "generationConfig": {"temperature": 0.1, "maxOutputTokens": 600},
            }
            resp = requests.post(url, params={"key": gemini_key}, json=payload, timeout=20)
            if resp.status_code == 200:
                data = resp.json()
                parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
                out = "".join(p.get("text", "") for p in parts).strip().strip('"')
                if out:
                    return out, f"gemini:{model_name}"
            else:
                errors.append(f"gemini HTTP {resp.status_code}")
        except Exception as exc:
            errors.append(f"gemini: {exc}")

    raise RuntimeError("; ".join(errors) or "No LLM API key configured for translation.")


def _translate_via_deep_translator(text: str, source_lang: str, target_lang: str) -> tuple[str, str]:
    from deep_translator import GoogleTranslator

    src = "auto" if source_lang == "auto" else source_lang
    translator = GoogleTranslator(source=src, target=target_lang)
    translated = translator.translate(text)
    if not translated or not isinstance(translated, str):
        raise RuntimeError("Translation service returned empty result.")
    return translated.strip(), "google_translate"


def translate_text(
    text: str,
    source_lang: str = "auto",
    target_lang: str = "en",
    medical_context: bool = True,
) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if not cleaned:
        return {
            "original_text": text,
            "translated_text": "",
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": False,
            "error": "Empty text provided.",
        }

    if target_lang not in SUPPORTED_LANGUAGES:
        return {
            "original_text": cleaned,
            "translated_text": cleaned,
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": False,
            "error": f"Unsupported target language '{target_lang}'. Supported: en, te, hi.",
        }

    if source_lang != "auto" and source_lang not in SUPPORTED_LANGUAGES:
        return {
            "original_text": cleaned,
            "translated_text": cleaned,
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": False,
            "error": f"Unsupported source language '{source_lang}'. Supported: en, te, hi, auto.",
        }

    if source_lang == target_lang:
        return {
            "original_text": cleaned,
            "translated_text": cleaned,
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": True,
            "provider": "identity",
        }

    errors = []

    if TRANSLATION_PROVIDER in ("auto", "llm"):
        try:
            translated_out, provider = _translate_via_llm(
                cleaned,
                source_lang=source_lang,
                target_lang=target_lang,
                medical_context=medical_context,
            )
            return {
                "original_text": cleaned,
                "translated_text": translated_out,
                "source_lang": source_lang,
                "target_lang": target_lang,
                "translated": True,
                "provider": provider,
            }
        except Exception as exc:
            errors.append(str(exc))
            if TRANSLATION_PROVIDER == "llm":
                return {
                    "original_text": cleaned,
                    "translated_text": cleaned,
                    "source_lang": source_lang,
                    "target_lang": target_lang,
                    "translated": False,
                    "error": "; ".join(errors),
                }

    try:
        translated_out, provider = _translate_via_deep_translator(cleaned, source_lang, target_lang)
        return {
            "original_text": cleaned,
            "translated_text": translated_out,
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": True,
            "provider": provider,
        }
    except Exception as exc:
        errors.append(str(exc))
        return {
            "original_text": cleaned,
            "translated_text": cleaned,
            "source_lang": source_lang,
            "target_lang": target_lang,
            "translated": False,
            "error": "; ".join(errors),
        }
