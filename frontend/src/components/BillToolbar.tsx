import { useState } from "react";
import { Button } from "./Layout";
import { MonthPicker } from "./MonthPicker";
import type { BillType } from "../types";

export function BillToolbar({
  idPrefix,
  search,
  restaurant,
  restaurants,
  month,
  year,
  sort,
  billType,
  years,
  searchPlaceholder,
  onSearchChange,
  onRestaurantChange,
  onMonthChange,
  onYearChange,
  onSortChange,
  onBillTypeChange,
  onReset,
}: {
  idPrefix: string;
  search: string;
  restaurant: string;
  restaurants: string[];
  month: string;
  year: string;
  sort: "asc" | "desc";
  billType: BillType | "";
  years: number[];
  searchPlaceholder: string;
  onSearchChange: (value: string) => void;
  onRestaurantChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  onYearChange: (value: string) => void;
  onSortChange: (value: "asc" | "desc") => void;
  onBillTypeChange: (value: BillType | "") => void;
  onReset: () => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const yearOptions = years.length > 0 ? years : [new Date().getFullYear()];
  const restaurantOptions =
    restaurant && !restaurants.includes(restaurant) ? [restaurant, ...restaurants] : restaurants;
  const activeFilterCount = [restaurant, month, year, billType, sort !== "desc" ? "sort" : ""].filter(Boolean).length;
  const panelId = `${idPrefix}-filters`;

  return (
    <div className="bill-toolbar">
      <search className="bill-search" aria-label="Search bills">
        <label className="visually-hidden" htmlFor={`${idPrefix}-search`}>Search bills</label>
        <span className="bill-search-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="2" />
            <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </span>
        <input
          id={`${idPrefix}-search`}
          className="input"
          type="search"
          value={search}
          placeholder={searchPlaceholder}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </search>
      <button
        type="button"
        className={`bill-filter-toggle${filtersOpen ? " is-open" : ""}${activeFilterCount ? " has-filters" : ""}`}
        aria-expanded={filtersOpen}
        aria-controls={panelId}
        onClick={() => setFiltersOpen((open) => !open)}
      >
        <span>Filters{activeFilterCount ? ` (${activeFilterCount})` : ""}</span>
        <span className="bill-filter-toggle-arrow" aria-hidden="true" />
      </button>
      {filtersOpen ? (
        <div id={panelId} className="bill-filter-panel">
          <div className="field">
            <label htmlFor={`${idPrefix}-restaurant`}>Restaurant</label>
            <select
              id={`${idPrefix}-restaurant`}
              className="select"
              value={restaurant}
              onChange={(e) => onRestaurantChange(e.target.value)}
            >
              <option value="">All restaurants</option>
              {restaurantOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          <div className="bill-toolbar-row">
            <div className="field">
              <label htmlFor={`${idPrefix}-month`}>Month</label>
              <MonthPicker id={`${idPrefix}-month`} value={month} onChange={onMonthChange} />
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-year`}>Year</label>
              <select
                id={`${idPrefix}-year`}
                className="select"
                value={year}
                onChange={(e) => onYearChange(e.target.value)}
              >
                <option value="">All years</option>
                {yearOptions.map((item) => (
                  <option key={item} value={String(item)}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-sort`}>Sort</label>
              <select
                id={`${idPrefix}-sort`}
                className="select"
                value={sort}
                onChange={(e) => onSortChange(e.target.value === "asc" ? "asc" : "desc")}
              >
                <option value="desc">Newest first</option>
                <option value="asc">Oldest first</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-bill-type`}>Bill type</label>
              <select
                id={`${idPrefix}-bill-type`}
                className="select"
                value={billType}
                onChange={(e) =>
                  onBillTypeChange(
                    e.target.value === "normal" || e.target.value === "delivery" ? e.target.value : ""
                  )
                }
              >
                <option value="">All bills</option>
                <option value="normal">Normal</option>
                <option value="delivery">Delivery</option>
              </select>
            </div>
            <Button className="btn-secondary" onClick={onReset}>
              Reset
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
