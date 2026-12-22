        .eq('id', existing.id)
        .select('*')
        .single()
    : await supabase
        .from('order_uploads')
        .insert(recordPayload)
        .select('*')
        .single();

  const { data: saved, error: upsertError } = saveResult;

  if (upsertError || !saved) {
    return errorResponse(
      'ไม่สามารถบันทึกข้อมูลรูปภาพลงฐานข้อมูลได้',
      500,
      'DB_ERROR',
      upsertError?.message,
    );
  }

  // ลบไฟล์เก่าบน R2 แบบ best-effort หากมีการอัปโหลดทับช่องเดิม
  if (existing) {
    const keysToDelete: string[] = [];
    if (existing.original_key && existing.original_key !== body.originalKey) {
      keysToDelete.push(existing.original_key);
    }
    if (existing.thumb_key && existing.thumb_key !== body.thumbKey) {
      keysToDelete.push(existing.thumb_key);
    }
    if (keysToDelete.length > 0) {
      await Promise.allSettled(keysToDelete.map((k) => deleteR2Object(env, k)));
    }
  }

  const thumbUrl = await createPresignedGetUrl(env, saved.thumb_key, 1800);

  return jsonResponse({
    upload: {
      ...saved,
      thumb_url: thumbUrl,
    },
  });
};
