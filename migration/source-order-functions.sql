-- PostgreSQL reference only; not executable on D1.
CREATE OR REPLACE FUNCTION public.vineyard_adjust_inventory(p_inventory_id uuid, p_delta numeric, p_reason text)
 RETURNS vineyard_inventory
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.vineyard_inventory;
  v_user uuid := public.vineyard_current_employee_id();
begin
  if v_user is null then
    raise exception 'Nicht angemeldet.';
  end if;

  if not (select public.vineyard_has_permission('inventory_edit')) then
    raise exception 'Keine Berechtigung für Lageränderungen.';
  end if;

  if p_delta = 0 then
    raise exception 'Die Bestandsänderung darf nicht 0 sein.';
  end if;

  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Ein Grund ist erforderlich.';
  end if;

  select *
  into v_item
  from public.vineyard_inventory
  where id = p_inventory_id
  for update;

  if not found then
    raise exception 'Lagerartikel nicht gefunden.';
  end if;

  if v_item.quantity + p_delta < 0 then
    raise exception 'Bestand kann nicht negativ werden.';
  end if;

  update public.vineyard_inventory
  set quantity = quantity + p_delta,
      updated_at = now(),
      updated_by = v_user
  where id = p_inventory_id
  returning * into v_item;

  insert into public.vineyard_inventory_movements
    (inventory_id, delta, reason, created_by)
  values
    (p_inventory_id, p_delta, trim(p_reason), v_user);

  insert into public.vineyard_audit_log
    (actor_id, action, entity, entity_id, details)
  values
    (v_user, 'Lagerbestand geändert', 'inventory', p_inventory_id::text,
     jsonb_build_object(
       'delta', p_delta,
       'reason', trim(p_reason),
       'item_name', v_item.item_name,
       'category', v_item.category
     ));

  return v_item;
end;
$function$


CREATE OR REPLACE FUNCTION public.vineyard_create_order_v2(p_customer_name text, p_delivery_date date, p_delivery_requested boolean, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_order_id uuid; v_order_number text; v_token text; v_subtotal numeric:=0; v_delivery_fee numeric:=0; v_total numeric:=0; v_item jsonb; v_inventory public.vineyard_inventory%rowtype; v_quantity numeric;
BEGIN
 IF length(trim(coalesce(p_customer_name,'')))<2 THEN RAISE EXCEPTION 'Bitte gib deinen Namen an.'; END IF;
 IF p_delivery_date IS NULL THEN RAISE EXCEPTION 'Bitte gib ein Lieferdatum an.'; END IF;
 IF p_delivery_date<current_date THEN RAISE EXCEPTION 'Das Lieferdatum darf nicht in der Vergangenheit liegen.'; END IF;
 IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Bitte wähle mindestens ein Produkt aus.'; END IF;
 IF jsonb_array_length(p_items)>50 THEN RAISE EXCEPTION 'Zu viele Positionen.'; END IF;
 INSERT INTO public.vineyard_orders(customer_name,customer_email,customer_phone,customer_address,customer_note,delivery_date,delivery_requested) VALUES(trim(p_customer_name),'','','','',p_delivery_date,coalesce(p_delivery_requested,false)) RETURNING id,order_number,customer_token INTO v_order_id,v_order_number,v_token;
 FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
  SELECT * INTO v_inventory FROM public.vineyard_inventory WHERE id=nullif(v_item->>'inventory_id','')::uuid AND category='Produkte' AND is_available=true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ein ausgewähltes Produkt ist nicht mehr verfügbar.'; END IF;
  v_quantity:=(v_item->>'quantity')::numeric;
  IF v_quantity IS NULL OR v_quantity<=0 OR v_quantity>10000 THEN RAISE EXCEPTION 'Ungültige Bestellmenge für %.',v_inventory.item_name; END IF;
  IF coalesce(v_inventory.sale_price,0)<=0 THEN RAISE EXCEPTION 'Für % ist kein gültiger Verkaufspreis hinterlegt.',v_inventory.item_name; END IF;
  INSERT INTO public.vineyard_order_items(order_id,inventory_id,item_name,unit,quantity,unit_price) VALUES(v_order_id,v_inventory.id,v_inventory.item_name,v_inventory.unit,v_quantity,round(v_inventory.sale_price::numeric,2));
  v_subtotal:=v_subtotal+(v_quantity*round(v_inventory.sale_price::numeric,2));
 END LOOP;
 v_subtotal:=round(v_subtotal,2); v_delivery_fee:=CASE WHEN coalesce(p_delivery_requested,false) THEN round(v_subtotal*0.10,2) ELSE 0 END; v_total:=round(v_subtotal+v_delivery_fee,2);
 UPDATE public.vineyard_orders SET total=v_total,delivery_fee=v_delivery_fee,updated_at=now() WHERE id=v_order_id;
 INSERT INTO public.vineyard_audit_log(actor_id,action,entity,entity_id,details) VALUES(NULL,'Bestellung eingegangen','order',v_order_id::text,jsonb_build_object('order_number',v_order_number,'customer_name',trim(p_customer_name),'delivery_date',p_delivery_date,'delivery_requested',coalesce(p_delivery_requested,false),'subtotal',v_subtotal,'delivery_fee',v_delivery_fee,'total',v_total,'status','Eingegangen'));
 RETURN jsonb_build_object('id',v_order_id,'order_number',v_order_number,'customer_token',v_token,'subtotal',v_subtotal,'delivery_fee',v_delivery_fee,'total',v_total,'delivery_date',p_delivery_date,'delivery_requested',coalesce(p_delivery_requested,false));
EXCEPTION WHEN OTHERS THEN IF v_order_id IS NOT NULL THEN DELETE FROM public.vineyard_orders WHERE id=v_order_id; END IF; RAISE;
END;
$function$


CREATE OR REPLACE FUNCTION public.vineyard_delete_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.vineyard_orders%rowtype;
  v_user uuid := public.vineyard_current_employee_id();
begin
  if v_user is null or not public.vineyard_has_permission('orders_manage') then
    raise exception 'Keine Berechtigung für Bestellungen.';
  end if;

  select * into v_order from public.vineyard_orders where id=p_order_id;
  if not found then raise exception 'Bestellung nicht gefunden.'; end if;
  if v_order.status = 'Bestellung abgeschlossen' then
    raise exception 'Abgeschlossene Bestellungen können nicht gelöscht werden, da Lager und Kasse bereits verbucht wurden.';
  end if;

  delete from public.vineyard_orders where id=p_order_id;

  insert into public.vineyard_audit_log(actor_id,action,entity,entity_id,details)
  values(v_user,'Bestellung gelöscht','order',p_order_id::text,jsonb_build_object(
    'order_number',v_order.order_number,'status',v_order.status,'total',v_order.total
  ));
end;
$function$


CREATE OR REPLACE FUNCTION public.vineyard_update_order_status(p_order_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.vineyard_orders%rowtype;
  v_user uuid := public.vineyard_current_employee_id();
  v_role text;
  v_employee_name text;
  v_commission numeric;
  v_item record;
  v_inventory public.vineyard_inventory%rowtype;
  v_movement_id uuid;
  v_cash_id uuid;
  v_reason text;
begin
  if v_user is null or not public.vineyard_has_permission('orders_manage') then
    raise exception 'Keine Berechtigung für Bestellungen.';
  end if;

  if p_status not in ('In Bearbeitung','Abhol-/Versandbereit','Bestellung abgeschlossen','Storniert') then
    raise exception 'Ungültiger Bestellstatus.';
  end if;

  select * into v_order
  from public.vineyard_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Bestellung nicht gefunden.';
  end if;

  select role_key into v_role
  from public.vineyard_profiles
  where user_id = v_user and active = true;

  if p_status = 'In Bearbeitung' then
    if v_order.status <> 'Eingegangen' then
      raise exception 'Diese Bestellung kann nicht mehr angenommen werden.';
    end if;

    select display_name into v_employee_name
    from public.vineyard_profiles
    where user_id = v_user and active = true;

    if v_employee_name is null then
      raise exception 'Kein aktives Mitarbeiterprofil gefunden.';
    end if;

    v_commission := round(v_order.total * 0.30, 2);

    update public.vineyard_orders
    set status = 'In Bearbeitung',
        employee_id = v_user,
        commission_rate = 30,
        commission_amount = v_commission,
        accepted_at = now(),
        updated_at = now()
    where id = p_order_id;

    insert into public.vineyard_audit_log(actor_id, action, entity, entity_id, details)
    values(
      v_user, 'Bestellung angenommen', 'order', p_order_id::text,
      jsonb_build_object(
        'order_number', v_order.order_number,
        'employee_id', v_user,
        'employee_name', v_employee_name,
        'commission_rate', 30,
        'commission_amount', v_commission
      )
    );

  elsif p_status = 'Abhol-/Versandbereit' then
    if v_order.status <> 'In Bearbeitung' then
      raise exception 'Nur Bestellungen in Bearbeitung können als abhol-/versandbereit markiert werden.';
    end if;
    if v_order.employee_id <> v_user and v_role not in ('master','familienvogt','familienrat','geschaeftsfuehrer') then
      raise exception 'Nur der zugewiesene Mitarbeiter oder eine berechtigte Leitung kann den Status ändern.';
    end if;

    update public.vineyard_orders
    set status = 'Abhol-/Versandbereit', updated_at = now()
    where id = p_order_id;

    insert into public.vineyard_audit_log(actor_id, action, entity, entity_id, details)
    values(v_user, 'Bestellung abhol-/versandbereit', 'order', p_order_id::text,
      jsonb_build_object('order_number', v_order.order_number, 'employee_id', v_order.employee_id));

  elsif p_status = 'Bestellung abgeschlossen' then
    if v_order.status <> 'Abhol-/Versandbereit' then
      raise exception 'Die Bestellung muss zuerst als abhol-/versandbereit markiert werden.';
    end if;
    -- Jeder Mitarbeiter mit orders_manage darf eine abhol-/versandbereite Bestellung abschließen.
    -- Die Provision wird im Frontend anhand von completed_by dem abschließenden Mitarbeiter zugeordnet.

    for v_item in
      select * from public.vineyard_order_items
      where order_id = p_order_id
      order by inventory_id
    loop
      select * into v_inventory
      from public.vineyard_inventory
      where id = v_item.inventory_id
      for update;

      if not found then
        raise exception 'Das Produkt % existiert nicht mehr im Lager.', v_item.item_name;
      end if;

      if v_inventory.category <> 'Produkte' then
        raise exception 'Das Produkt % ist kein Lagerprodukt.', v_item.item_name;
      end if;

      if v_inventory.quantity < v_item.quantity then
        raise exception 'Nicht genügend Bestand für %. Verfügbar: % %; benötigt: % %.',
          v_inventory.item_name, v_inventory.quantity, v_inventory.unit, v_item.quantity, v_item.unit;
      end if;

      update public.vineyard_inventory
      set quantity = quantity - v_item.quantity,
          updated_at = now(),
          updated_by = v_user
      where id = v_inventory.id
      returning id into v_inventory.id;

      v_reason := 'Bestellung ' || v_order.order_number || ' abgeschlossen: ' ||
        to_char(v_item.quantity, 'FM999999990.######') || ' ' || v_item.unit || ' ' || v_item.item_name;

      insert into public.vineyard_inventory_movements(
        inventory_id, delta, reason, created_by
      )
      values(v_inventory.id, -v_item.quantity, v_reason, v_user)
      returning id into v_movement_id;
    end loop;

    insert into public.vineyard_cashbook(
      kind, amount, category, description, created_by, source_type, source_id
    )
    values(
      'in', v_order.total, 'Bestellung',
      'Bestellung ' || v_order.order_number || ' abgeschlossen' ||
        case when v_order.delivery_requested then ' · Lieferung +10%' else '' end,
      v_user, 'order', p_order_id
    )
    returning id into v_cash_id;

    v_commission := coalesce(nullif(v_order.commission_amount, 0), round(v_order.total * 0.30, 2));

    update public.vineyard_orders
    set status = 'Bestellung abgeschlossen',
        completed_by = v_user,
        commission_rate = coalesce(nullif(v_order.commission_rate, 0), 30),
        commission_amount = v_commission,
        completed_at = now(),
        fulfillment_cashbook_id = v_cash_id,
        updated_at = now()
    where id = p_order_id;

    insert into public.vineyard_audit_log(actor_id, action, entity, entity_id, details)
    values(
      v_user, 'Bestellung abgeschlossen', 'order', p_order_id::text,
      jsonb_build_object(
        'order_number', v_order.order_number,
        'employee_id', v_order.employee_id,
        'commission_amount', v_commission,
        'total', v_order.total,
        'delivery_requested', v_order.delivery_requested,
        'delivery_fee', v_order.delivery_fee,
        'cashbook_id', v_cash_id
      )
    );

  elsif p_status = 'Storniert' then
    if v_order.status = 'Bestellung abgeschlossen' then
      raise exception 'Eine abgeschlossene Bestellung kann nicht storniert werden.';
    end if;
    if v_order.employee_id is not null and v_order.employee_id <> v_user and v_role not in ('master','familienvogt','familienrat','geschaeftsfuehrer') then
      raise exception 'Nur der zugewiesene Mitarbeiter oder eine berechtigte Leitung kann diese Bestellung stornieren.';
    end if;

    update public.vineyard_orders
    set status = 'Storniert', updated_at = now()
    where id = p_order_id;

    insert into public.vineyard_audit_log(actor_id, action, entity, entity_id, details)
    values(
      v_user, 'Bestellung storniert', 'order', p_order_id::text,
      jsonb_build_object('order_number', v_order.order_number)
    );
  end if;

  return (
    select to_jsonb(o)
    from public.vineyard_orders o
    where o.id = p_order_id
  );
end;
$function$
