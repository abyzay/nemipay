import { supabase } from '@/services/supabase';
import type { PosCategory, PosCategoryDraft } from '../types';
import { uploadPosImageToStorage } from './imageUploadService';

const CATEGORY_SELECT = 'id, name, description, image_url';

interface CategoryRow {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
}

function mapCategoryRow(row: CategoryRow): PosCategory {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    imageUrl: row.image_url ?? null,
  };
}

function normalizeDescription(description?: string | null): string | null {
  const trimmed = description?.trim() ?? '';
  return trimmed.length > 0 ? trimmed.slice(0, 160) : null;
}

function isMissingRpcError(error: { code?: string; message: string }, fnName: string): boolean {
  const lower = error.message.toLowerCase();
  return (
    error.code === 'PGRST202' ||
    lower.includes('schema cache') ||
    (lower.includes('could not find the function') && lower.includes(fnName))
  );
}

export async function fetchActiveCategories(merchantId?: string): Promise<PosCategory[]> {
  let query = supabase
    .from('categories')
    .select(CATEGORY_SELECT)
    .eq('active', true)
    .order('created_at', { ascending: true })
    .limit(200);

  if (merchantId) {
    query = query.eq('merchant_id', merchantId);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => mapCategoryRow(row));
}

export async function createCategory(
  merchantId: string,
  draft: PosCategoryDraft
): Promise<PosCategory> {
  const uploadedImageUrl = await uploadPosImageToStorage(merchantId, 'categories', draft);

  const { data, error } = await supabase
    .from('categories')
    .insert({
      merchant_id: merchantId,
      name: draft.name.trim(),
      description: normalizeDescription(draft.description),
      image_url: uploadedImageUrl,
      active: true,
    })
    .select(CATEGORY_SELECT)
    .single();

  if (error || !data) {
    if (error?.code === '23505') {
      throw new Error('Ya existe una categoría activa con ese nombre.');
    }
    throw new Error(error?.message ?? 'No se pudo crear la categoría.');
  }

  return mapCategoryRow(data);
}

export async function updateCategory(
  categoryId: string,
  draft: PosCategoryDraft,
  merchantId?: string
): Promise<PosCategory> {
  let resolvedImageUrl: string | null | undefined;
  if (draft.imageUri !== undefined) {
    if (!draft.imageUri) {
      resolvedImageUrl = null;
    } else if (draft.imageUri.startsWith('https://')) {
      resolvedImageUrl = draft.imageUri;
    } else if (draft.imageUri.startsWith('http://')) {
      throw new Error('Las URLs de imágenes externas deben usar HTTPS.');
    } else {
      let ownerId = merchantId;
      if (!ownerId) {
        const { data: userData } = await supabase.auth.getUser();
        ownerId = userData.user?.id;
      }
      if (!ownerId) {
        throw new Error('Sesión requerida para subir la foto.');
      }
      resolvedImageUrl = await uploadPosImageToStorage(ownerId, 'categories', draft, categoryId);
    }
  }

  const trimmedName = draft.name.trim();
  const descriptionValue = normalizeDescription(draft.description);
  const updateImage = resolvedImageUrl !== undefined;

  const { data, error } = await supabase.rpc('update_pos_category', {
    p_category_id: categoryId,
    p_name: trimmedName,
    p_description: descriptionValue,
    p_image_url: updateImage ? (resolvedImageUrl ?? null) : null,
    p_update_image: updateImage,
  });

  if (error) {
    if (isMissingRpcError(error, 'update_pos_category')) {
      const updatePayload: {
        name: string;
        description: string | null;
        image_url?: string | null;
      } = {
        name: trimmedName,
        description: descriptionValue,
      };
      if (updateImage) {
        updatePayload.image_url = resolvedImageUrl;
      }

      let catQuery = supabase.from('categories').update(updatePayload).eq('id', categoryId);
      if (merchantId) {
        catQuery = catQuery.eq('merchant_id', merchantId);
      }
      const fallback = await catQuery.select(CATEGORY_SELECT).single();

      if (fallback.error || !fallback.data) {
        if (fallback.error?.code === '23505') {
          throw new Error('Ya existe una categoría activa con ese nombre.');
        }
        throw new Error(fallback.error?.message ?? 'No se pudo actualizar la categoría.');
      }

      let prodQuery = supabase
        .from('products')
        .update({ category: trimmedName })
        .eq('category_id', categoryId);
      if (merchantId) {
        prodQuery = prodQuery.eq('merchant_id', merchantId);
      }
      await prodQuery;

      return mapCategoryRow(fallback.data);
    }

    if (error.code === '23505') {
      throw new Error('Ya existe una categoría activa con ese nombre.');
    }
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error('No se pudo actualizar la categoría.');
  }

  return mapCategoryRow(data);
}

export async function archiveCategory(categoryId: string, merchantId?: string): Promise<void> {
  const { error } = await supabase.rpc('archive_pos_category', {
    p_category_id: categoryId,
  });

  if (error) {
    if (isMissingRpcError(error, 'archive_pos_category')) {
      let productsQuery = supabase
        .from('products')
        .update({ category_id: null, category: 'General' })
        .eq('category_id', categoryId);
      if (merchantId) {
        productsQuery = productsQuery.eq('merchant_id', merchantId);
      }
      const productsRes = await productsQuery;
      if (productsRes.error) {
        throw new Error(productsRes.error.message);
      }

      let catArchiveQuery = supabase
        .from('categories')
        .update({ active: false })
        .eq('id', categoryId);
      if (merchantId) {
        catArchiveQuery = catArchiveQuery.eq('merchant_id', merchantId);
      }
      const fallback = await catArchiveQuery;
      if (fallback.error) {
        throw new Error(fallback.error.message);
      }
      return;
    }
    throw new Error(error.message);
  }
}
